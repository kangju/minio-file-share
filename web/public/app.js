'use strict';

(function (root, factory) {
  const helpers = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = helpers;
  if (typeof document !== 'undefined') helpers.init(document);
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function formatBytes(bytes) {
    const amount = Number(bytes);
    if (!Number.isFinite(amount) || amount <= 0) return '0 B';
    if (amount < 1024) return `${Math.floor(amount)} B`;
    const units = ['KB', 'MB', 'GB', 'TB'];
    let value = amount;
    let unit = -1;
    do { value /= 1024; unit += 1; } while (value >= 1024 && unit < units.length - 1);
    return `${new Intl.NumberFormat('en', { maximumFractionDigits: value >= 10 ? 0 : 1 }).format(value)} ${units[unit]}`;
  }

  function fileIconForName(filename) {
    const extension = String(filename || '').split('.').pop().toLowerCase();
    if (/^(png|jpe?g|gif|webp|svg|avif|heic)$/.test(extension)) return 'image';
    if (extension === 'pdf') return 'pdf';
    if (/^(zip|rar|7z|tar|gz|bz2|xz)$/.test(extension)) return 'archive';
    if (/^(mp3|m4a|wav|flac|aac|ogg)$/.test(extension)) return 'audio';
    if (/^(mp4|mov|mkv|webm|avi)$/.test(extension)) return 'video';
    if (/^(js|mjs|cjs|ts|tsx|jsx|json|html|css|md|py|go|rs|java|c|h|sh|yml|yaml|xml)$/.test(extension)) return 'code';
    if (/^(doc|docx|xls|xlsx|ppt|pptx|txt|rtf|odt|ods|odp)$/.test(extension)) return 'document';
    return 'file';
  }

  function createIcon(documentRef, kind) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = documentRef.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('aria-hidden', 'true');
    const paths = {
      file: ['M7 3.75h6l4 4V20H7z', 'M13 3.75v4h4', 'M10 12h4M10 15.5h4'],
      document: ['M7 3.75h6l4 4V20H7z', 'M13 3.75v4h4', 'M10 12h4M10 15.5h4'],
      code: ['M7 8 3.5 12 7 16', 'm17 8 3.5 4-3.5 4', 'm14.5 6-5 12'],
      pdf: ['M7 3.75h6l4 4V20H7z', 'M13 3.75v4h4', 'M9 14h6M9 16.5h4'],
      image: ['M5 5h14v14H5z', 'm6.5 16 4-4 3 3 2-2 2 2', 'M15.5 9h.01'],
      archive: ['M4 7h16v13H4z', 'M3 4h18v3H3z', 'M10 11h4'],
      audio: ['M10 18V5l10-2v13', 'M10 18c0 1.1-1.3 2-3 2s-3-.9-3-2 1.3-2 3-2 3 .9 3 2Z', 'M20 16c0 1.1-1.3 2-3 2s-3-.9-3-2 1.3-2 3-2 3 .9 3 2Z'],
      video: ['M4 6h12v12H4z', 'm16 10 4-2v8l-4-2z']
    };
    for (const d of paths[kind] || paths.file) {
      const path = documentRef.createElementNS(ns, 'path');
      path.setAttribute('d', d);
      svg.append(path);
    }
    return svg;
  }

  function init(documentRef) {
    const byId = id => documentRef.getElementById(id);
    const input = byId('file-input');
    const zone = byId('drop-zone');
    if (!input || !zone) return;
    const maxSize = byId('max-size');
    const status = byId('upload-status');
    const progressWrap = byId('progress-wrap');
    const progress = byId('upload-progress');
    const progressLabel = byId('progress-label');
    const progressValue = byId('progress-value');
    const content = byId('files-content');
    const skeleton = byId('skeleton');
    const list = byId('file-list');
    const empty = byId('empty-state');
    const error = byId('error-state');
    const count = byId('file-count');
    const toast = byId('toast');
    let maximumMb = 100;
    let busy = false;
    let toastTimer;

    const showToast = (message, isError = false) => {
      toast.textContent = message;
      toast.classList.toggle('is-error', isError);
      toast.hidden = false;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { toast.hidden = true; }, 4200);
    };
    const setBusy = value => {
      busy = value;
      input.disabled = value;
      zone.classList.toggle('is-disabled', value);
      zone.setAttribute('aria-disabled', String(value));
    };
    const setListState = state => {
      content.setAttribute('aria-busy', state === 'loading' ? 'true' : 'false');
      skeleton.hidden = state !== 'loading';
      list.hidden = state !== 'ready';
      empty.hidden = state !== 'empty';
      error.hidden = state !== 'error';
    };
    const formatDate = value => {
      if (!value) return '日時不明';
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return '日時不明';
      return new Intl.DateTimeFormat('ja-JP', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
    };
    const renderFiles = files => {
      list.replaceChildren();
      count.textContent = String(files.length);
      if (!files.length) { setListState('empty'); return; }
      for (const file of files) {
        const row = documentRef.createElement('article');
        row.className = 'file-row';
        const icon = documentRef.createElement('span');
        const kind = fileIconForName(file.name);
        icon.className = 'file-icon';
        icon.dataset.kind = kind;
        icon.append(createIcon(documentRef, kind));
        const metadata = documentRef.createElement('div');
        metadata.className = 'file-meta';
        const name = documentRef.createElement('p');
        name.className = 'file-name';
        name.textContent = file.name || 'download';
        const details = documentRef.createElement('p');
        details.className = 'file-details';
        const size = documentRef.createElement('span');
        size.textContent = formatBytes(file.size);
        const date = documentRef.createElement('span');
        date.textContent = formatDate(file.lastModified);
        details.append(size, date);
        metadata.append(name, details);
        const download = documentRef.createElement('a');
        download.className = 'download-link';
        download.href = `/api/files/${encodeURIComponent(file.id)}/download`;
        download.setAttribute('download', '');
        download.append(createIcon(documentRef, 'file'));
        const label = documentRef.createElement('span');
        label.textContent = 'Download';
        download.append(label);
        row.append(icon, metadata, download);
        list.append(row);
      }
      setListState('ready');
    };
    const loadFiles = async () => {
      setListState('loading');
      try {
        const response = await fetch('/api/files', { headers: { Accept: 'application/json' } });
        if (!response.ok) throw new Error('Could not load files');
        const result = await response.json();
        if (!Array.isArray(result.files)) throw new Error('Invalid file list');
        renderFiles(result.files);
      } catch {
        count.textContent = '—';
        setListState('error');
      }
    };
    const showUploadError = message => {
      status.textContent = message;
      status.classList.add('is-error');
      showToast(message, true);
    };
    const upload = file => {
      if (!file || busy) return;
      const maxBytes = maximumMb * 1024 * 1024;
      if (file.size > maxBytes) {
        showUploadError(`This file is larger than the ${maximumMb} MB limit.`);
        return;
      }
      status.textContent = `Preparing ${file.name}`;
      status.classList.remove('is-error');
      progressWrap.hidden = false;
      progress.value = 0;
      progressValue.textContent = '0%';
      progressLabel.textContent = 'Uploading…';
      setBusy(true);
      const form = new FormData();
      form.append('file', file, file.name);
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/files');
      xhr.responseType = 'json';
      xhr.upload.addEventListener('progress', event => {
        if (!event.lengthComputable) return;
        const percent = Math.min(99, Math.round(event.loaded / event.total * 100));
        progress.value = percent;
        progressValue.textContent = `${percent}%`;
        status.textContent = `Uploading ${file.name}`;
      });
      xhr.addEventListener('load', () => {
        setBusy(false);
        progressWrap.hidden = true;
        if (xhr.status >= 200 && xhr.status < 300) {
          progress.value = 100;
          status.textContent = `${file.name} uploaded successfully.`;
          status.classList.remove('is-error');
          showToast('File uploaded successfully.');
          void loadFiles();
        } else {
          const message = xhr.status === 413 ? `This file is larger than the ${maximumMb} MB limit.` : 'Upload failed. Please try again.';
          showUploadError(message);
        }
        input.value = '';
      });
      xhr.addEventListener('error', () => {
        setBusy(false); progressWrap.hidden = true; input.value = '';
        showUploadError('Upload failed because of a network error. Please try again.');
      });
      xhr.addEventListener('abort', () => {
        setBusy(false); progressWrap.hidden = true; input.value = '';
        showUploadError('Upload was cancelled.');
      });
      xhr.send(form);
    };

    input.addEventListener('change', () => {
      zone.classList.remove('is-dragging');
      if (input.files && input.files[0]) upload(input.files[0]);
    });
    zone.addEventListener('click', () => { if (!busy) { zone.classList.remove('is-dragging'); input.click(); } });
    zone.addEventListener('keydown', event => {
      if (busy || (event.key !== 'Enter' && event.key !== ' ')) return;
      event.preventDefault(); input.click();
    });
    for (const eventName of ['dragenter', 'dragover']) zone.addEventListener(eventName, event => {
      event.preventDefault(); if (!busy) zone.classList.add('is-dragging');
    });
    for (const eventName of ['dragleave', 'drop']) zone.addEventListener(eventName, event => {
      event.preventDefault(); zone.classList.remove('is-dragging');
    });
    zone.addEventListener('drop', event => {
      if (busy) return;
      const files = event.dataTransfer && event.dataTransfer.files;
      if (files && files.length > 1) showUploadError('Choose one file at a time.');
      else if (files && files[0]) upload(files[0]);
    });
    byId('retry-button').addEventListener('click', () => { void loadFiles(); });
    fetch('/api/config', { headers: { Accept: 'application/json' } }).then(response => {
      if (!response.ok) throw new Error('config');
      return response.json();
    }).then(config => {
      if (Number.isFinite(config.maxUploadMb) && config.maxUploadMb > 0) maximumMb = config.maxUploadMb;
      maxSize.textContent = `${maximumMb} MB`;
    }).catch(() => { maxSize.textContent = `${maximumMb} MB`; });
    void loadFiles();
  }

  return { formatBytes, fileIconForName, init };
});
