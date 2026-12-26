// The device side of attachments: the pickers, the picture conversion, the cache, and handing a file to Android.
// Every call into those packages is here; what to do with a file is decided in chatFiles.ts and attachments.ts,
// which test without a phone.
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat, type ImageRef } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import * as Sharing from 'expo-sharing';

import { cachePlace, mimeFor, nextName } from './attachments';
import {
  DOCUMENT_MAX, fitSize, JPEG_QUALITY, pickedKind, PICTURE_UPLOAD_MAX, saveFormat, type Picked,
} from './chatFiles';
import type { Client } from './http';

// images only, and the untouched file: fitting it is `prepare`'s job
const PHOTO_OPTIONS: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], allowsEditing: false, base64: false, quality: 1 };

function fromPhotos(result: ImagePicker.ImagePickerResult): Picked[] {
  if (result.canceled) return [];
  return result.assets.map(a => ({
    uri: a.uri, name: a.fileName ?? '', type: a.mimeType ?? '', size: a.fileSize ?? 0, width: a.width, height: a.height,
  }));
}

/** Opens the phone's camera app. 'denied' when the owner refuses the camera; [] when they back out. */
export async function takePhoto(): Promise<Picked[] | 'denied'> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) return 'denied';
  return fromPhotos(await ImagePicker.launchCameraAsync(PHOTO_OPTIONS));
}

/** Android's photo picker: pictures only, up to `limit`. [] when cancelled. */
export async function pickPhotos(limit: number): Promise<Picked[]> {
  // the picker reads a limit of 0 as no limit at all
  if (limit < 1) return [];
  return fromPhotos(await ImagePicker.launchImageLibraryAsync({ ...PHOTO_OPTIONS, allowsMultipleSelection: true, selectionLimit: limit }));
}

/** Android's file picker: any type, several. [] when cancelled. */
export async function pickFiles(): Promise<Picked[]> {
  // copied to the cache, as the picker's own content:// address may not be readable later
  const result = await DocumentPicker.getDocumentAsync({ type: '*/*', multiple: true, copyToCacheDirectory: true });
  if (result.canceled) return [];
  return result.assets.map(a => ({ uri: a.uri, name: a.name, type: a.mimeType ?? '', size: a.size ?? 0 }));
}

/** `prepare` found the file over its limit: told apart from a file that cannot be read, to say the right sentence. */
export class TooLarge extends Error {}

/** The bytes to upload, as base64, with the cache copies it made removed by `cleanup`. Rejects when the file
 *  cannot be read or converted, with `TooLarge` when one sent unchanged is over its limit. The picker's own file is
 *  left alone: a picture chip still shows it. */
export async function prepare(f: Picked): Promise<{ data: string; cleanup(): void }> {
  const kind = pickedKind(f);
  if (kind !== 'convert') {
    const file = new File(f.uri);
    // a picker may give no size, which `precheck` lets through: ask the file before reading it whole
    if (file.size > (kind === 'asis' ? PICTURE_UPLOAD_MAX : DOCUMENT_MAX)) throw new TooLarge();
    return { data: await file.base64(), cleanup: () => {} };
  }

  const context = ImageManipulator.manipulate(f.uri);
  const images: ImageRef[] = [];
  let saved;
  try {
    let image = await context.renderAsync();
    images.push(image);
    // the decoded picture's own size: the file picker gives none, and this one is already turned the right way up
    const size = fitSize(image.width, image.height);
    if (size) {
      image = await context.resize(size).renderAsync();
      images.push(image);
    }
    saved = await image.saveAsync({ format: saveFormat(f) === 'png' ? SaveFormat.PNG : SaveFormat.JPEG, compress: JPEG_QUALITY });
  } finally {
    // decoded bitmaps are large: let them go now, not whenever the garbage collector gets to them
    for (const image of images) image.release();
    context.release();
  }
  const cleanup = () => discard(saved.uri);
  try {
    return { data: await new File(saved.uri).base64(), cleanup };
  } catch (e) {
    cleanup();
    throw e;
  }
}

/** Removes a picker's copy from the cache; never rejects. */
export function discard(uri: string): void {
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // a copy left behind costs only cache space, which Android reclaims itself
  }
}

/** Downloads `path` from the computer into the cache as `name` and answers the file's uri. Rejects as
 *  `Client.download` does. */
export async function fetchToCache(client: Client, path: string, name: string): Promise<string> {
  const place = cachePlace(path, name);
  const folder = new Directory(Paths.cache, 'attachments', place.folder);
  folder.create({ intermediates: true, idempotent: true });
  // the download overwrites a file already there (`downloadFile` asks for that): the same file, fetched before
  const file = new File(folder, place.file);
  await client.download(path, file.uri);
  return file.uri;
}

/** Hands the file to an app that opens it. false when no app can. */
export async function openFile(uri: string): Promise<boolean> {
  const file = new File(uri);
  const mimeType = mimeFor(file.name);
  if (!(await file.canPreview({ mimeType }))) return false;
  await file.preview({ mimeType });
  return true;
}

export async function shareFile(uri: string): Promise<void> {
  await Sharing.shareAsync(uri, { mimeType: mimeFor(new File(uri).name) });
}

/** Lets the owner pick a folder and copies the file into it. false when they back out. */
// A copy that fails part-way can leave a cut-off file in the owner's folder: the package gives no handle to remove it.
export async function saveFile(uri: string): Promise<boolean> {
  let folder: Directory;
  try {
    folder = await Directory.pickDirectoryAsync();
  } catch (e) {
    // backing out is a rejection here, not an answer
    if ((e as { code?: string }).code === 'ERR_PICKER_CANCELLED') return false;
    throw e;
  }
  const file = new File(uri);
  try {
    // no `overwrite`, here or below: a file of the owner's is never replaced
    await file.copy(folder);
  } catch (e) {
    if (!isTaken(e)) throw e;
    await copyRenamed(file, folder, e);
  }
  return true;
}

// by the code: a listing of a picked folder has no reliable names, and `info().files` sizes the whole tree first
const isTaken = (e: unknown) => (e as { code?: string }).code === 'ERR_DESTINATION_ALREADY_EXISTS';

// `copy` into a folder keeps the source's name, so the next free name is given to a second copy in the cache, in a
// folder of its own where no fetched file can be in its way
async function copyRenamed(file: File, folder: Directory, taken: unknown): Promise<void> {
  const staging = new Directory(Paths.cache, 'attachments-saving');
  staging.create({ intermediates: true, idempotent: true });
  for (let n = 2; n <= 9; n++) {
    const renamed = new File(staging, nextName(file.name, n));
    try {
      await file.copy(renamed, { overwrite: true });
      await renamed.copy(folder);
      return;
    } catch (e) {
      if (!isTaken(e)) throw e;
    } finally {
      discard(renamed.uri);
    }
  }
  throw taken;
}
