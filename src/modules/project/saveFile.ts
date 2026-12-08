import { downloadText } from './common.tsx';
import { downloadZip, type ZipEntry } from './zipFiles.ts';

/**
 * FR-401: saving to a place the person chooses. Where the browser offers the File System Access API (Microsoft Edge and
 * Chrome on a local or secure origin) the save dialog lets the person pick the folder and file name; elsewhere the file
 * goes to the browser's download folder, which the person can also set to "ask where to save each file".
 */
export type SaveResult = 'saved' | 'downloaded' | 'cancelled';

interface Writable { write: (data: Blob) => Promise<void>; close: () => Promise<void> }
interface FileHandle { createWritable: () => Promise<Writable> }
interface DirHandle {
  getDirectoryHandle: (name: string, o: { create: boolean }) => Promise<DirHandle>;
  getFileHandle: (name: string, o: { create: boolean }) => Promise<FileHandle>;
}
interface Pickers {
  showSaveFilePicker?: (o: { suggestedName: string; types: { description: string; accept: Record<string, string[]> }[] }) => Promise<FileHandle>;
  showDirectoryPicker?: (o: { mode: 'readwrite'; id?: string }) => Promise<DirHandle>;
}

const pickers = () => (typeof window === 'undefined' ? {} : (window as unknown as Pickers));
const isAbort = (e: unknown) => (e as { name?: string } | null)?.name === 'AbortError';
const blobOf = (content: string | Uint8Array, mime: string) => new Blob([content as BlobPart], { type: `${mime};charset=utf-8` });

export const canChooseLocation = () => typeof pickers().showSaveFilePicker === 'function';

/** Saves one text file where the person chooses; falls back to a download when the browser cannot ask. */
export async function saveTextAs(fileName: string, text: string, mime: string, description: string): Promise<SaveResult> {
  const pick = pickers().showSaveFilePicker;
  if (pick) {
    try {
      const ext = fileName.slice(fileName.lastIndexOf('.'));
      const handle = await pick({ suggestedName: fileName, types: [{ description, accept: { [mime]: [ext] } }] });
      const w = await handle.createWritable();
      await w.write(blobOf(text, mime));
      await w.close();
      return 'saved';
    } catch (e) {
      if (isAbort(e)) return 'cancelled';
      // Not allowed here (e.g. inside a frame): use the download instead.
    }
  }
  downloadText(fileName, text, mime);
  return 'downloaded';
}

const MIME: Record<string, string> = { '.html': 'text/html', '.md': 'text/markdown', '.txt': 'text/plain', '.csv': 'text/csv', '.json': 'application/json' };

/** Saves several files into a folder the person chooses (sub-folders are created); falls back to one ZIP download. */
export async function saveFilesToFolder(entries: ZipEntry[], zipName: string): Promise<SaveResult> {
  const pick = pickers().showDirectoryPicker;
  if (pick) {
    try {
      const root = await pick({ mode: 'readwrite', id: 'bas-analysis-package' });
      for (const entry of entries) {
        const parts = entry.name.split('/').filter(Boolean);
        let dir = root;
        for (const folder of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(folder, { create: true });
        const name = parts[parts.length - 1]!;
        const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
        await w.write(blobOf(entry.content, MIME[name.slice(name.lastIndexOf('.'))] ?? 'application/octet-stream'));
        await w.close();
      }
      return 'saved';
    } catch (e) {
      if (isAbort(e)) return 'cancelled';
    }
  }
  downloadZip(zipName, entries);
  return 'downloaded';
}
