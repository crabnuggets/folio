import { useEffect, useRef, useState } from 'react';
import type { S } from '../lib/api';
import { Close, Plus } from '../components/icons';

export type Picked = { name: string; media_type: S['ImportFile']['media_type']; data: string; size: number };
const kinds: Record<string, string> = { 'application/pdf': 'PDF', 'image/png': 'PNG', 'image/jpeg': 'JPG', 'image/webp': 'WEBP', 'image/gif': 'GIF' };
const maxFiles = 5;
// The request carries the files as base64, which is a third larger than the files.
const maxBytes = 16 * 1024 * 1024;
const total = (files: Picked[]) => files.reduce((sum, file) => sum + file.size, 0);

const readFile = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});
const size = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** Adds files to those already kept, dropping the oldest once one request cannot carry them all. */
export function keepFiles(kept: Picked[], added: Picked[]) {
  const files = [...kept.filter(file => !added.some(other => other.data === file.data)), ...added];
  while (files.length > maxFiles || total(files) > maxBytes) files.shift();
  return files;
}
export const forRequest = (files: Picked[]) => files.map(({ name, media_type, data }) => ({ name, media_type, data }));

/** The files a request takes with it. Mounted only while the owner may choose them. */
export function FilePicker({ files, onChange, label, hint, disabled = false }: { files: Picked[]; onChange(files: Picked[]): void; label: string; hint: string; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState('');
  // The list as it is now. Reading a file takes time, and files can be added or removed meanwhile.
  const latest = useRef(files); latest.current = files;
  const list = (next: Picked[]) => { latest.current = next; onChange(next); };
  const open = useRef(!disabled); open.current = !disabled;
  useEffect(() => () => { open.current = false; }, []);
  const add = async (dropped: Iterable<File>) => {
    // A drop or paste empties its own list once the event ends, so copy it first.
    const incoming = [...dropped];
    let message = '';
    for (const file of incoming) {
      const full = () => latest.current.length >= maxFiles;
      const heavy = () => total(latest.current) + file.size > maxBytes;
      if (!(file.type in kinds)) { message = `${file.name} is not a PDF or an image. Attach PDF, PNG, JPEG, WebP or GIF files.`; continue; }
      if (full()) { message = `Claude takes up to ${maxFiles} files at once.`; break; }
      if (heavy()) { message = `${file.name} makes these files larger than 16 MB. Import it separately.`; continue; }
      let data: string;
      try { data = await readFile(file); } catch { message = `${file.name} could not be read. Attach it again.`; continue; }
      if (!open.current) return;
      if (full()) { message = `Claude takes up to ${maxFiles} files at once.`; break; }
      if (heavy()) { message = `${file.name} makes these files larger than 16 MB. Import it separately.`; continue; }
      // Folio sends the name only as a label, so a very long one is shortened.
      list([...latest.current, { name: (file.name || 'Pasted image').slice(0, 80), media_type: file.type as Picked['media_type'], data, size: file.size }]);
    }
    if (open.current) setProblem(message);
  };
  // A paste reaches the picker wherever focus is in the dialog.
  const adding = useRef(add); adding.current = add;
  useEffect(() => {
    if (disabled) return;
    const paste = (event: ClipboardEvent) => { if (event.clipboardData?.files.length) { event.preventDefault(); void adding.current(event.clipboardData.files); } };
    document.addEventListener('paste', paste);
    return () => document.removeEventListener('paste', paste);
  }, [disabled]);
  return <>
    <div className="import-drop" onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); if (!disabled) void add(event.dataTransfer.files); }}>
      {files.length > 0 && <ul className="import-files" aria-label={label}>{files.map((file, index) => <li key={index}>
        <span className="import-kind" aria-hidden="true">{kinds[file.media_type]}</span>
        <span className="import-file"><span>{file.name}</span><small>{size(file.size)}</small></span>
        <button type="button" className="icon-button quiet" disabled={disabled} aria-label={`Remove ${file.name}`} onClick={() => { list(latest.current.filter((_, at) => at !== index)); setProblem(''); }}><Close /></button>
      </li>)}</ul>}
      <div className="import-add">
        <input ref={input} type="file" className="sr-only" tabIndex={-1} aria-label={label} multiple disabled={disabled} accept={Object.keys(kinds).join(',')} onChange={event => { void add([...(event.target.files ?? [])]); event.target.value = ''; }} />
        <button type="button" className="quiet" disabled={disabled || files.length >= maxFiles} onClick={() => input.current?.click()}><Plus />Add files</button>
        <p className="hint">{hint} Up to {maxFiles} files.</p>
      </div>
    </div>
    {problem && <p className="notice is-error" role="alert">{problem}</p>}
  </>;
}
