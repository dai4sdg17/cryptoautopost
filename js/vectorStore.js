// vectorStore.js — IndexedDB로 글 본문(posts)과 임베딩 벡터(vectors)를 누적/검색
const DB_NAME = "autoposting";
const DB_VERSION = 1;
const STORE_POSTS = "posts";
const STORE_VECTORS = "vectors";

let _dbPromise = null;

function openDB() {
  if (_dbPromise) return _dbPromise;
  _dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_POSTS)) {
        db.createObjectStore(STORE_POSTS, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORE_VECTORS)) {
        db.createObjectStore(STORE_VECTORS, { keyPath: "postId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return _dbPromise;
}

function tx(store, mode, fn) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction(store, mode);
        const s = t.objectStore(store);
        const result = fn(s);
        t.oncomplete = () => resolve(result && result.value !== undefined ? result.value : result);
        t.onerror = () => reject(t.error);
      })
  );
}

function reqToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// 새 글 저장 (벡터는 별도). id 자동 생성.
export async function savePost(post) {
  const id = post.id || `post_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const record = { ...post, id, createdAt: post.createdAt || new Date().toISOString() };
  const db = await openDB();
  await new Promise((resolve, reject) => {
    const t = db.transaction(STORE_POSTS, "readwrite");
    t.objectStore(STORE_POSTS).put(record);
    t.oncomplete = resolve;
    t.onerror = () => reject(t.error);
  });
  return record;
}

// 벡터 저장 { postId, embedding, model, dim }
export async function saveVector(vec) {
  const db = await openDB();
  await new Promise((resolve, reject) => {
    const t = db.transaction(STORE_VECTORS, "readwrite");
    t.objectStore(STORE_VECTORS).put(vec);
    t.oncomplete = resolve;
    t.onerror = () => reject(t.error);
  });
}

export async function listPosts() {
  const db = await openDB();
  const posts = await reqToPromise(db.transaction(STORE_POSTS).objectStore(STORE_POSTS).getAll());
  const vectors = await reqToPromise(db.transaction(STORE_VECTORS).objectStore(STORE_VECTORS).getAll());
  const vecSet = new Set(vectors.map((v) => v.postId));
  return posts
    .map((p) => ({ ...p, vectorized: vecSet.has(p.id) }))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export async function getPost(id) {
  const db = await openDB();
  return reqToPromise(db.transaction(STORE_POSTS).objectStore(STORE_POSTS).get(id));
}

export async function deletePost(id) {
  const db = await openDB();
  await new Promise((resolve, reject) => {
    const t = db.transaction([STORE_POSTS, STORE_VECTORS], "readwrite");
    t.objectStore(STORE_POSTS).delete(id);
    t.objectStore(STORE_VECTORS).delete(id);
    t.oncomplete = resolve;
    t.onerror = () => reject(t.error);
  });
}

// 코사인 유사도
function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

// queryVec 와 가장 유사한 글 top-K 반환 (개인 규모 → brute-force)
export async function searchTopK(queryVec, k = 3) {
  if (!queryVec || k <= 0) return [];
  const db = await openDB();
  const vectors = await reqToPromise(db.transaction(STORE_VECTORS).objectStore(STORE_VECTORS).getAll());
  if (!vectors.length) return [];
  const scored = vectors
    .map((v) => ({ postId: v.postId, score: cosine(queryVec, v.embedding) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
  // 본문 결합
  const results = [];
  for (const s of scored) {
    const post = await getPost(s.postId);
    if (post) results.push({ ...post, score: s.score });
  }
  return results;
}

export async function countVectorized() {
  const db = await openDB();
  const vectors = await reqToPromise(db.transaction(STORE_VECTORS).objectStore(STORE_VECTORS).getAll());
  return vectors.length;
}
