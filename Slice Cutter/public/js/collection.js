(function () {
  function createCollection(elements, hooks) {
    function render(assets) {
      elements.count.textContent = `(${assets.length})`;
      elements.empty.classList.toggle('hidden', assets.length !== 0);
      elements.download.disabled = assets.length === 0;
      elements.list.replaceChildren();
      for (const asset of assets) {
        const item = document.createElement('li');
        const thumb = document.createElement('button');
        thumb.type = 'button';
        thumb.className = 'thumb checker';
        const img = document.createElement('img');
        img.src = asset.url;
        img.alt = asset.filename;
        const caption = document.createElement('span');
        caption.textContent = `${asset.filename} · ${asset.width}×${asset.height} · ${window.SliceAssets.methodLabel(asset.method)}`;
        thumb.append(img, caption);
        thumb.addEventListener('click', () => hooks.onPreview(asset));
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'delete';
        remove.textContent = 'Delete';
        remove.addEventListener('click', () => hooks.onDelete(asset));
        item.append(thumb, remove);
        elements.list.append(item);
      }
    }

    function openPreview(asset) {
      elements.modal.classList.remove('hidden');
      elements.preview.src = asset.url;
      elements.caption.textContent = `${asset.filename} · ${asset.width}×${asset.height} · ${window.SliceAssets.methodLabel(asset.method)}`;
    }

    function closePreview() {
      elements.modal.classList.add('hidden');
      elements.preview.removeAttribute('src');
    }

    elements.close.addEventListener('click', closePreview);
    elements.modal.addEventListener('click', (event) => {
      if (event.target === elements.modal) closePreview();
    });

    return { render, openPreview, closePreview };
  }

  window.SliceCollection = { createCollection };
})();
