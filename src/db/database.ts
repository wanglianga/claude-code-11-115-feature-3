/**
 * IndexedDB 持久化：books / positions / bookmarks / settings。
 * 不依赖第三方库，直接封装原生 API。
 *
 * 注意：页码、行号等布局派生值一律不入库；
 * 入库的位置只有（稳定段落号, 码点偏移）。
 */

import type {
  AlignDoc,
  BilingualPosition,
  BookJson,
  Bookmark,
  Position,
  ReaderSettings,
} from '../types';

const DB_NAME = 'ebook-reader';
// v2：新增 alignments（对齐文档）与 bilingualPositions（双语续读位置）两库
const DB_VERSION = 2;

export const DEFAULT_SETTINGS: ReaderSettings = {
  id: 'global',
  fontSize: 18,
  lineHeight: 1.6,
  fontFamily: 'system-ui, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif',
};

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('books')) {
        db.createObjectStore('books', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('positions')) {
        db.createObjectStore('positions', { keyPath: 'bookId' });
      }
      if (!db.objectStoreNames.contains('bookmarks')) {
        const s = db.createObjectStore('bookmarks', { keyPath: 'id' });
        s.createIndex('byBook', 'bookId', { unique: false });
      }
      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('alignments')) {
        db.createObjectStore('alignments', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('bilingualPositions')) {
        db.createObjectStore('bilingualPositions', { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB 打开失败'));
  });
  return dbPromise;
}

function tx<T>(store: string, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const req = run(t.objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('IndexedDB 操作失败'));
      }),
  );
}

// ---------------------------------------------------------------- books

export async function saveBook(book: BookJson): Promise<void> {
  await tx('books', 'readwrite', (s) => s.put(book));
}

export async function getBook(id: string): Promise<BookJson | undefined> {
  return tx('books', 'readonly', (s) => s.get(id)) as Promise<BookJson | undefined>;
}

export async function listBooks(): Promise<BookJson[]> {
  return (await tx('books', 'readonly', (s) => s.getAll())) as BookJson[];
}

// ---------------------------------------------------------------- positions

export async function savePosition(pos: Position): Promise<void> {
  await tx('positions', 'readwrite', (s) => s.put(pos));
}

export async function getPosition(bookId: string): Promise<Position | undefined> {
  return tx('positions', 'readonly', (s) => s.get(bookId)) as Promise<Position | undefined>;
}

// ---------------------------------------------------------------- bookmarks

export async function saveBookmark(bm: Bookmark): Promise<void> {
  await tx('bookmarks', 'readwrite', (s) => s.put(bm));
}

export async function deleteBookmark(id: string): Promise<void> {
  await tx('bookmarks', 'readwrite', (s) => s.delete(id));
}

export async function listBookmarks(bookId: string): Promise<Bookmark[]> {
  const all = (await tx('bookmarks', 'readonly', (s) => s.getAll())) as Bookmark[];
  return all.filter((b) => b.bookId === bookId).sort((a, b) => a.createdAt - b.createdAt);
}

// ---------------------------------------------------------------- settings

export async function saveSettings(settings: ReaderSettings): Promise<void> {
  await tx('settings', 'readwrite', (s) => s.put(settings));
}

export async function getSettings(): Promise<ReaderSettings | undefined> {
  return tx('settings', 'readonly', (s) => s.get('global')) as Promise<ReaderSettings | undefined>;
}

// ---------------------------------------------------------------- alignments

export async function saveAlignment(doc: AlignDoc): Promise<void> {
  await tx('alignments', 'readwrite', (s) => s.put(doc));
}

export async function getAlignment(id: string): Promise<AlignDoc | undefined> {
  return tx('alignments', 'readonly', (s) => s.get(id)) as Promise<AlignDoc | undefined>;
}

export async function listAlignments(): Promise<AlignDoc[]> {
  return (await tx('alignments', 'readonly', (s) => s.getAll())) as AlignDoc[];
}

// ---------------------------------------------------------------- bilingualPositions

export async function saveBilingualPosition(pos: BilingualPosition): Promise<void> {
  await tx('bilingualPositions', 'readwrite', (s) => s.put(pos));
}

export async function getBilingualPosition(id: string): Promise<BilingualPosition | undefined> {
  return tx('bilingualPositions', 'readonly', (s) => s.get(id)) as Promise<BilingualPosition | undefined>;
}
