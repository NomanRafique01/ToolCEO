/**
 * electron/sabr_downloader.js
 *
 * YouTube SABR stream extractor and downloader running inside Electron's
 * trusted Chromium session (with googlevideo SabrStream + net.request).
 */

const { BrowserWindow, session, net } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');

const GUEST_PARTITION = 'persist:toolceo_guest';
const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const CACHE_TTL_MS = 15 * 60 * 1000;

const _contextCache = new Map();
const _inflightExtractions = new Map();
let _activeExtractionCount = 0;
let _googlevideoPromise = null;
let _bridgeServer = null;
let _bridgePort = 0;

function _loadGooglevideo() {
  if (!_googlevideoPromise) {
    _googlevideoPromise = Promise.all([
      import('googlevideo/sabr-stream'),
      import('googlevideo/protos'),
    ]).then(([sabrMod, protosMod]) => ({
      SabrStream: sabrMod.SabrStream,
      protos: protosMod,
    }));
  }
  return _googlevideoPromise;
}

function extractYouTubeVideoId(rawUrl) {
  try {
    const u = new URL(String(rawUrl));
    const host = u.hostname.toLowerCase();
    if (host.includes('youtu.be')) {
      return u.pathname.replace(/^\/+/, '').split('/')[0] || null;
    }
    if (host.includes('youtube.com')) {
      if (u.searchParams.get('v')) return u.searchParams.get('v');
      const m = u.pathname.match(/\/(?:shorts|live|embed)\/([^/?#]+)/);
      if (m) return m[1];
    }
  } catch (_) {}
  return null;
}

function _makeSessionFetch(ses) {
  if (typeof ses.fetch === 'function') {
    return async (input, init = {}) => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      const headers = new Headers(init.headers || {});
      headers.delete('accept-encoding');
      headers.set('User-Agent', CHROME_UA);
      headers.set('Origin', 'https://www.youtube.com');
      headers.set('Referer', 'https://www.youtube.com/');
      return ses.fetch(url, { ...init, headers });
    };
  }

  return async (input, init = {}) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;

    return new Promise((resolve, reject) => {
      const req = net.request({ method: init.method || 'GET', url, session: ses });
      const hdrs =
        init.headers instanceof Headers
          ? Object.fromEntries(init.headers.entries())
          : init.headers || {};

      for (const [k, v] of Object.entries(hdrs)) {
        if (v !== undefined && k.toLowerCase() !== 'accept-encoding') {
          req.setHeader(k, String(v));
        }
      }
      req.setHeader('User-Agent', CHROME_UA);
      req.setHeader('Origin', 'https://www.youtube.com');
      req.setHeader('Referer', 'https://www.youtube.com/');

      let streamController = null;
      let settled = false;

      const abortHandler = () => {
        settled = true;
        try { req.abort(); } catch (_) {}
        if (streamController) {
          try { streamController.error(new Error('Aborted')); } catch (_) {}
        } else {
          reject(new Error('Aborted'));
        }
      };
      if (init.signal) {
        if (init.signal.aborted) {
          abortHandler();
          return;
        }
        init.signal.addEventListener('abort', abortHandler, { once: true });
      }

      req.on('response', (res) => {
        const outHeaders = new Headers();
        for (const [k, v] of Object.entries(res.headers)) {
          if (Array.isArray(v)) outHeaders.set(k, v.join(', '));
          else if (v !== undefined) outHeaders.set(k, String(v));
        }

        const stream = new ReadableStream({
          start(controller) {
            streamController = controller;
            res.on('data', (chunk) => {
              if (settled) return;
              try {
                controller.enqueue(new Uint8Array(chunk));
              } catch (_) {}
            });
            res.on('end', () => {
              if (settled) return;
              settled = true;
              if (init.signal) init.signal.removeEventListener('abort', abortHandler);
              try { controller.close(); } catch (_) {}
            });
            res.on('error', (err) => {
              if (settled) return;
              settled = true;
              if (init.signal) init.signal.removeEventListener('abort', abortHandler);
              try { controller.error(err); } catch (_) {}
            });
          },
          cancel() {
            settled = true;
            if (init.signal) init.signal.removeEventListener('abort', abortHandler);
            try { req.abort(); } catch (_) {}
          },
        });

        resolve(new Response(stream, { status: res.statusCode, headers: outHeaders }));
      });

      req.on('error', (err) => {
        if (init.signal) init.signal.removeEventListener('abort', abortHandler);
        if (!settled) {
          settled = true;
          reject(err);
        }
      });

      if (init.body) {
        const b = ArrayBuffer.isView(init.body)
          ? Buffer.from(init.body.buffer, init.body.byteOffset, init.body.byteLength)
          : Buffer.from(init.body);
        req.write(b);
      }
      req.end();
    });
  };
}

async function _doExtractYouTubeSabrContext(videoId, rawUrl) {
  const { protos } = await _loadGooglevideo();
  const ses = session.fromPartition(GUEST_PARTITION);

  try {
    await ses.cookies.set({
      url: 'https://www.youtube.com',
      name: 'SOCS',
      value: 'CAESEwgDEgk0ODE3Nzk3MjQaAmVuIAEaBgiA_LyaBg',
      domain: '.youtube.com',
      path: '/',
      secure: true,
      httpOnly: false,
    });
  } catch (_) {}

  let captured = null;
  const onBeforeRequest = (details) => {
    if (details.method === 'POST' && details.uploadData?.[0]?.bytes && !captured) {
      try {
        const reqMsg = protos.VideoPlaybackAbrRequest.decode(
          new Uint8Array(details.uploadData[0].bytes)
        );
        const pot = reqMsg?.streamerContext?.poToken;
        if (pot && pot.length >= 30) {
          const u = new URL(details.url);
          u.searchParams.delete('rn');
          u.searchParams.delete('rbuf');
          u.searchParams.delete('fallback_count');
          captured = {
            sabrUrl: u.toString(),
            poTokenB64: Buffer.from(pot).toString('base64'),
            clientInfo: reqMsg.streamerContext.clientInfo,
          };
        }
      } catch (_) {}
    }
  };

  _activeExtractionCount += 1;
  ses.webRequest.onBeforeRequest(
    { urls: ['*://*.googlevideo.com/videoplayback*'] },
    onBeforeRequest
  );

  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 720,
    webPreferences: {
      partition: GUEST_PARTITION,
      nodeIntegration: false,
      contextIsolation: true,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  win.webContents.setAudioMuted(true);
  win.webContents.setUserAgent(CHROME_UA);

  try {
    const loadPromise = new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(t);
        win.webContents.removeListener('dom-ready', done);
        win.webContents.removeListener('did-fail-load', done);
        resolve();
      };
      const t = setTimeout(done, 10000);
      win.webContents.once('dom-ready', done);
      win.webContents.once('did-fail-load', done);
      win.loadURL(`https://www.youtube.com/watch?v=${videoId}&hl=en`, { userAgent: CHROME_UA }).catch(done);
    });

    await loadPromise;

    const deadline = Date.now() + 10000;
    let playerData = null;
    let nudged = false;

    while (Date.now() < deadline) {
      if (!playerData) {
        playerData = await win.webContents.executeJavaScript(`
          (() => {
            const mp = document.getElementById('movie_player');
            const p = (mp && typeof mp.getPlayerResponse === 'function' ? mp.getPlayerResponse() : null)
                   || window.ytInitialPlayerResponse;
            if (!p || !p.videoDetails) return null;
            const thumbs = p.videoDetails.thumbnail?.thumbnails || [];
            return {
              videoId: p.videoDetails.videoId,
              title: p.videoDetails.title || 'YouTube Video',
              duration: Number(p.videoDetails.lengthSeconds || 0),
              uploader: p.videoDetails.author || '',
              thumbnail: thumbs.length ? thumbs[thumbs.length - 1].url : '',
              playabilityStatus: p.playabilityStatus?.status || '',
              playabilityReason: p.playabilityStatus?.reason || '',
              videoPlaybackUstreamerConfig:
                p.playerConfig?.mediaCommonConfig?.mediaUstreamerRequestConfig?.videoPlaybackUstreamerConfig || '',
              serverAbrStreamingUrl: p.streamingData?.serverAbrStreamingUrl || '',
              adaptiveFormats: p.streamingData?.adaptiveFormats || [],
              clientVersion: window.ytcfg?.get?.('INNERTUBE_CLIENT_VERSION') || '2.20261217.11.00',
            };
          })()
        `).catch(() => null);
      }

      if (playerData && !nudged) {
        nudged = true;
        await win.webContents.executeJavaScript(`
          (() => {
            const mp = document.getElementById('movie_player');
            if (mp && typeof mp.playVideo === 'function') mp.playVideo();
          })()
        `).catch(() => {});
      }

      if (captured && playerData && playerData.adaptiveFormats?.length > 0) {
        break;
      }
      await new Promise((r) => setTimeout(r, 180));
    }

    if (!playerData || !playerData.adaptiveFormats?.length) {
      return {
        ok: false,
        error: playerData?.playabilityReason || 'Could not load video formats.',
      };
    }

    if (!captured) {
      return {
        ok: false,
        error: 'Could not obtain YouTube stream session token.',
      };
    }

    const heights = new Set();
    for (const f of playerData.adaptiveFormats) {
      const h = Math.round(Number(f.height || 0));
      if (h > 0) heights.add(h);
    }
    const video_qualities = [...heights].sort((a, b) => b - a).map(String);

    const ctx = {
      ok: true,
      url: String(rawUrl),
      videoId,
      title: playerData.title,
      duration: playerData.duration,
      uploader: playerData.uploader,
      thumbnail: playerData.thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      extractor: 'YouTube',
      video_qualities,
      audio_formats: ['mp3', 'm4a', 'flac', 'wav', 'opus', 'aac', 'ogg'],
      sabrUrl: captured.sabrUrl,
      poTokenB64: captured.poTokenB64,
      clientInfo: captured.clientInfo || { clientName: 1, clientVersion: playerData.clientVersion },
      videoPlaybackUstreamerConfig: playerData.videoPlaybackUstreamerConfig,
      adaptiveFormats: playerData.adaptiveFormats,
      fetchedAt: Date.now(),
    };

    _contextCache.set(videoId, ctx);
    return ctx;
  } catch (err) {
    return { ok: false, error: err?.message || 'Guest extraction failed.' };
  } finally {
    _activeExtractionCount = Math.max(0, _activeExtractionCount - 1);
    if (_activeExtractionCount === 0) {
      try {
        ses.webRequest.onBeforeRequest({ urls: ['*://*.googlevideo.com/videoplayback*'] }, null);
      } catch (_) {}
    }
    if (!win.isDestroyed()) win.destroy();
  }
}

async function extractYouTubeSabrContext(rawUrl, { forceRefresh = false } = {}) {
  const videoId = extractYouTubeVideoId(rawUrl);
  if (!videoId) return { ok: false, error: 'Unsupported URL for YouTube extraction.' };

  if (!forceRefresh) {
    const cached = _contextCache.get(videoId);
    if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
      return cached;
    }
    if (_inflightExtractions.has(videoId)) {
      return _inflightExtractions.get(videoId);
    }
  }

  const p = _doExtractYouTubeSabrContext(videoId, rawUrl).finally(() => {
    _inflightExtractions.delete(videoId);
  });
  _inflightExtractions.set(videoId, p);
  return p;
}

function _pickVideoFormat(adaptiveFormats, quality, outFormat) {
  const videos = (adaptiveFormats || []).filter(
    (f) => Number(f.height || 0) > 0 && String(f.mimeType || '').startsWith('video/')
  );
  if (!videos.length) return undefined;

  let candidates = videos;
  if (quality && quality !== 'best' && /^\d+$/.test(String(quality))) {
    const targetH = Number(quality);
    const under = videos.filter((f) => Number(f.height || 0) <= targetH);
    if (under.length) candidates = under;
  }

  const maxH = Math.max(...candidates.map((f) => Number(f.height || 0)));
  const atBestHeight = candidates.filter((f) => Number(f.height || 0) === maxH);

  const preferMp4 = outFormat === 'mp4';
  const sorted = [...atBestHeight].sort((a, b) => {
    const am = String(a.mimeType || '').toLowerCase();
    const bm = String(b.mimeType || '').toLowerCase();
    if (preferMp4) {
      const aAvc = am.includes('avc1') ? 2 : am.includes('video/mp4') ? 1 : 0;
      const bAvc = bm.includes('avc1') ? 2 : bm.includes('video/mp4') ? 1 : 0;
      if (aAvc !== bAvc) return bAvc - aAvc;
    } else if (outFormat === 'webm') {
      const aW = am.includes('video/webm') ? 1 : 0;
      const bW = bm.includes('video/webm') ? 1 : 0;
      if (aW !== bW) return bW - aW;
    }
    return Number(b.bitrate || 0) - Number(a.bitrate || 0);
  });

  return sorted[0];
}

function _pickAudioFormat(adaptiveFormats, outFormat, mode) {
  const audios = (adaptiveFormats || []).filter(
    (f) => !Number(f.height || 0) && String(f.mimeType || '').startsWith('audio/')
  );
  if (!audios.length) return undefined;

  const preferMp4a = mode === 'video' && outFormat === 'mp4';
  const sorted = [...audios].sort((a, b) => {
    const am = String(a.mimeType || '').toLowerCase();
    const bm = String(b.mimeType || '').toLowerCase();
    if (preferMp4a) {
      const aM = am.includes('audio/mp4') ? 1 : 0;
      const bM = bm.includes('audio/mp4') ? 1 : 0;
      if (aM !== bM) return bM - aM;
    }
    return Number(b.bitrate || 0) - Number(a.bitrate || 0);
  });

  return sorted[0];
}

async function _pipeReadableToFile(stream, destPath, onBytes) {
  const reader = stream.getReader();
  const ws = fs.createWriteStream(destPath);
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const buf = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
      total += buf.length;
      onBytes(buf.length);
      if (!ws.write(buf)) {
        await new Promise((resolve, reject) => {
          const onDrain = () => {
            ws.off('error', onErr);
            resolve();
          };
          const onErr = (err) => {
            ws.off('drain', onDrain);
            reject(err);
          };
          ws.once('drain', onDrain);
          ws.once('error', onErr);
        });
      }
    }
    await new Promise((resolve, reject) => {
      ws.end(resolve);
      ws.on('error', reject);
    });
    return total;
  } catch (err) {
    try { ws.destroy(); } catch (_) {}
    try { await reader.cancel(); } catch (_) {}
    throw err;
  }
}

async function _handleSabrDownload(req, res) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch (_) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Invalid JSON body' }));
    return;
  }

  const { url, mode = 'video', quality = 'best', format = 'mp4', video_path, audio_path } = body;
  if (!url || !audio_path || (mode === 'video' && !video_path)) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Missing required download parameters' }));
    return;
  }

  res.writeHead(200, {
    'Content-Type': 'application/x-ndjson',
    'Cache-Control': 'no-cache',
  });
  const sendLine = (obj) => {
    if (!res.writableEnded) {
      res.write(JSON.stringify(obj) + '\n');
    }
  };

  let sabr = null;
  let aborted = false;
  let progressTimer = null;

  req.on('close', () => {
    if (!res.writableEnded) {
      aborted = true;
      if (progressTimer) clearInterval(progressTimer);
      if (sabr) {
        try { sabr.abort(); } catch (_) {}
      }
    }
  });

  try {
    sendLine({ type: 'phase', phase: 'starting' });
    const ctx = await extractYouTubeSabrContext(url);
    if (aborted) return;
    if (!ctx.ok) {
      sendLine({ type: 'error', error: ctx.error || 'Could not extract YouTube stream.' });
      res.end();
      return;
    }

    const { SabrStream } = await _loadGooglevideo();
    const ses = session.fromPartition(GUEST_PARTITION);

    const runAttempt = async (attemptCtx) => {
      const pickedAudio = _pickAudioFormat(attemptCtx.adaptiveFormats, format, mode);
      const pickedVideo = mode === 'video' ? _pickVideoFormat(attemptCtx.adaptiveFormats, quality, format) : undefined;

      if (!pickedAudio || (mode === 'video' && !pickedVideo)) {
        throw new Error('Requested quality format is not available for this video.');
      }

      sabr = new SabrStream({
        videoId: attemptCtx.videoId,
        fetchFunction: _makeSessionFetch(ses),
        serverAbrStreamingUrl: attemptCtx.sabrUrl,
        videoPlaybackUstreamerConfig: attemptCtx.videoPlaybackUstreamerConfig,
        clientInfo: attemptCtx.clientInfo,
        poToken: attemptCtx.poTokenB64,
        formats: attemptCtx.adaptiveFormats,
        callbacks: {
          onMintPoToken: async () => {
            const fresh = await extractYouTubeSabrContext(url, { forceRefresh: true });
            if (!fresh.ok || !fresh.poTokenB64) {
              throw new Error(fresh.error || 'PO token refresh failed');
            }
            return fresh.poTokenB64;
          },
          onReloadPlayerResponse: async () => {
            const fresh = await extractYouTubeSabrContext(url, { forceRefresh: true });
            if (!fresh.ok) throw new Error(fresh.error || 'Reload failed');
            return {
              serverAbrStreamingUrl: fresh.sabrUrl,
              videoPlaybackUstreamerConfig: fresh.videoPlaybackUstreamerConfig,
            };
          },
        },
      });

      let streamError = null;
      sabr.on('error', (err) => {
        streamError = err;
        console.error('[sabr_downloader] SabrStream error:', err?.message || err);
      });

      const { videoStream, audioStream, selectedFormats } = await sabr.start({
        videoFormat: pickedVideo,
        audioFormat: pickedAudio,
        enabledTrackTypes: mode === 'audio' ? 1 : 0, // 1=AUDIO_ONLY, 0=VIDEO_AND_AUDIO
        maxRetries: 5,
        stallDetectionMs: 45_000,
        isPostLiveDvr: false,
      });

      const expectedVideoBytes = mode === 'video' ? Number(selectedFormats.videoFormat?.contentLength || 0) : 0;
      const expectedAudioBytes = Number(selectedFormats.audioFormat?.contentLength || 0);
      const totalExpected = expectedVideoBytes + expectedAudioBytes;

      let downloadedBytes = 0;
      let lastBytes = 0;
      let lastTick = Date.now();

      progressTimer = setInterval(() => {
        if (aborted) return;
        const now = Date.now();
        const dt = Math.max(0.1, (now - lastTick) / 1000);
        const speedBps = (downloadedBytes - lastBytes) / dt;
        lastBytes = downloadedBytes;
        lastTick = now;
        const pct = totalExpected > 0 ? Math.min(99, Math.round((downloadedBytes / totalExpected) * 100)) : 10;
        sendLine({
          type: 'progress',
          downloaded_bytes: downloadedBytes,
          total_bytes: totalExpected,
          speed_bps: Math.max(0, speedBps),
          pct,
        });
      }, 250);

      try {
        const tasks = [
          _pipeReadableToFile(audioStream, audio_path, (n) => { downloadedBytes += n; }),
        ];
        if (mode === 'video' && videoStream) {
          tasks.push(_pipeReadableToFile(videoStream, video_path, (n) => { downloadedBytes += n; }));
        } else if (videoStream) {
          try { await videoStream.cancel(); } catch (_) {}
        }

        await Promise.all(tasks);
      } finally {
        if (progressTimer) {
          clearInterval(progressTimer);
          progressTimer = null;
        }
      }

      if (aborted) return null;
      if (streamError && downloadedBytes === 0) {
        throw streamError;
      }

      return { downloadedBytes, totalExpected, selectedFormats };
    };

    let result;
    try {
      result = await runAttempt(ctx);
    } catch (firstErr) {
      if (aborted) return;
      console.warn('[sabr_downloader] First attempt failed, refreshing context:', firstErr?.message || firstErr);
      const freshCtx = await extractYouTubeSabrContext(url, { forceRefresh: true });
      if (aborted) return;
      if (!freshCtx.ok) throw firstErr;
      result = await runAttempt(freshCtx);
    }

    if (!result || aborted) return;
    const { downloadedBytes, totalExpected, selectedFormats } = result;

    sendLine({
      type: 'done',
      downloaded_bytes: downloadedBytes,
      total_bytes: totalExpected || downloadedBytes,
      video_mime: selectedFormats.videoFormat?.mimeType || '',
      audio_mime: selectedFormats.audioFormat?.mimeType || '',
      video_height: selectedFormats.videoFormat?.height || 0,
    });
    res.end();
  } catch (err) {
    if (progressTimer) clearInterval(progressTimer);
    if (!aborted) {
      sendLine({ type: 'error', error: err?.message || 'YouTube stream download failed.' });
      res.end();
    }
  }
}

async function startSabrBridgeServer() {
  if (_bridgeServer && _bridgePort) {
    return `http://127.0.0.1:${_bridgePort}`;
  }
  _bridgeServer = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/sabr/download') {
      _handleSabrDownload(req, res);
      return;
    }
    res.writeHead(404);
    res.end('Not Found');
  });

  await new Promise((resolve) => _bridgeServer.listen(0, '127.0.0.1', resolve));
  _bridgePort = _bridgeServer.address().port;
  return `http://127.0.0.1:${_bridgePort}`;
}

function getSabrBridgeUrl() {
  return _bridgePort ? `http://127.0.0.1:${_bridgePort}` : '';
}

module.exports = {
  extractYouTubeVideoId,
  extractYouTubeSabrContext,
  startSabrBridgeServer,
  getSabrBridgeUrl,
};
