// The real file side of a download (expo-file-system): `Client.download` writes through `downloadFile`, and the voice
// takes its file operations from `fileOps`. Kept apart from http.ts and voice.ts, which take them as arguments.
import { Directory, File, Paths } from 'expo-file-system';

import { DownloadFailed, type Downloader } from './http';

export const downloadFile: Downloader = async (url, dest, { headers, onProgress, signal }) => {
  try {
    await File.downloadFileAsync(url, new File(dest), {
      headers, signal, idempotent: true, onProgress: p => onProgress(p.bytesWritten),
    });
  } catch (e) {
    // a non-2xx answer rejects with a message that holds the status; anything else is a failed connection
    const m = /\b([1-5]\d\d)\b/.exec(e instanceof Error ? e.message : String(e));
    throw new DownloadFailed(m ? Number(m[1]) : undefined);
  }
};

export async function removeFile(uri: string): Promise<void> {
  const f = new File(uri);
  if (f.exists) f.delete();
}

export const fileOps = {
  root: Paths.document.uri.endsWith('/') ? Paths.document.uri : `${Paths.document.uri}/`,
  size: async (uri: string) => {
    const f = new File(uri);
    return f.exists ? f.size : null;
  },
  move: async (from: string, to: string) => {
    await removeFile(to);
    new File(from).move(new File(to));
  },
  remove: removeFile,
  mkdir: async (uri: string) => {
    new Directory(uri).create({ intermediates: true, idempotent: true });
  },
  wait: (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)),
};
