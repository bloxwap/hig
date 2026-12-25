import type {SortedResult} from 'fumadocs-core/search';

export interface SearchRequest {id:number; query:string; from:string}
export type SearchReply = {id:number; results:SortedResult[]} | {id:number; error:string};

interface SearchEntry {
  title: string;
  url: string;
  breadcrumbs?: string[];
  keywords?: string;
}

interface IndexedEntry {
  result: SortedResult;
  titleLower: string;
  titleTokens: string[];
  keywordTokens: string[];
}

const TOKEN_SPLIT = /[^\p{L}\p{N}]+/u;
const tokenize = (text: string): string[] => text.toLowerCase().split(TOKEN_SPLIT).filter(Boolean);
const cache = new Map<string, Promise<IndexedEntry[]>>();
const MAX_INDEX_CACHE = 16;

function loadIndex(from: string): Promise<IndexedEntry[]> {
  let pending = cache.get(from);
  if (!pending) {
    pending = fetch(from)
      .then(async response => {
        if (!response.ok) throw new Error(`Failed to load search index (${response.status})`);
        const raw: unknown = await response.json();
        if (!Array.isArray(raw)) throw new Error('Invalid search index format');
        const indexed: IndexedEntry[] = [];
        for (const item of raw) {
          if (!item || typeof item !== 'object') continue;
          const entry = item as Partial<SearchEntry>;
          if (typeof entry.title !== 'string' || typeof entry.url !== 'string') continue;
          const breadcrumbs = Array.isArray(entry.breadcrumbs)
            ? entry.breadcrumbs.filter((b): b is string => typeof b === 'string')
            : undefined;
          const keywords = typeof entry.keywords === 'string' ? entry.keywords : '';
          indexed.push({
            result: {
              type: 'page',
              id: entry.url,
              url: entry.url,
              content: entry.title,
              ...(breadcrumbs ? {breadcrumbs} : {}),
            },
            titleLower: entry.title.toLowerCase(),
            titleTokens: tokenize(entry.title),
            keywordTokens: keywords ? tokenize(keywords) : [],
          });
        }
        return indexed;
      })
      .catch(error => {
        cache.delete(from);
        throw error;
      });
    if (cache.size >= MAX_INDEX_CACHE) cache.delete(cache.keys().next().value!);
    cache.set(from, pending);
  }
  return pending;
}

function scoreEntry(entry: IndexedEntry, terms: string[], phrase: string): number {
  let score = 0;
  for (const term of terms) {
    let best = 0;
    for (const token of entry.titleTokens) {
      if (token === term) { best = 12; break; }
      if (token.startsWith(term) && best < 6) best = 6;
    }
    if (best < 6) {
      for (const token of entry.keywordTokens) {
        if (token === term) { if (best < 2) best = 2; break; }
        if (token.startsWith(term) && best < 1) best = 1;
      }
    }
    if (best === 0) return 0;
    score += best;
  }
  if (entry.titleLower === phrase) score += 12;
  else if (entry.titleLower.startsWith(phrase)) score += 6;
  return score;
}

async function searchDocs(from: string, query: string): Promise<SortedResult[]> {
  const rawTerms = tokenize(query);
  if (!rawTerms.length) return [];
  const specific = rawTerms.filter(term => !/^(components?|widgets?)$/.test(term));
  const terms = specific.length ? specific : rawTerms;
  const phrase = terms.join(' ');
  const index = await loadIndex(from);
  const ranked: {score: number; order: number; result: SortedResult}[] = [];
  for (let i = 0; i < index.length; i++) {
    const score = scoreEntry(index[i]!, terms, phrase);
    if (score > 0) ranked.push({score, order: i, result: index[i]!.result});
  }
  ranked.sort((a, b) => b.score - a.score || a.order - b.order);
  return ranked.slice(0, 8).map(hit => hit.result);
}

async function answer({id,query,from}:SearchRequest){
  let reply:SearchReply;
  try {
    if (typeof query !== 'string' || typeof from !== 'string' || !from) {
      reply={id,results:[]};
    } else {
      const results = await searchDocs(from, query);
      reply={id,results:waiting?[]:results};
    }
  } catch(error) {
    reply={id,error:error instanceof Error?error.message:String(error)};
  }
  self.postMessage(reply);
}

let running=false;
let waiting:SearchRequest|undefined;

self.onmessage=async({data}:{data:SearchRequest})=>{
  if(!data||typeof data!=='object'||typeof data.id!=='number')return;
  if(running){
    // The dialog already discarded the previous query. Settle its promise without searching.
    if(waiting)self.postMessage({id:waiting.id,results:[]} satisfies SearchReply);
    waiting=data;
    return;
  }

  running=true;
  try{
    let next:SearchRequest|undefined=data;
    while(next){
      await answer(next);
      next=waiting;
      waiting=undefined;
    }
  }finally{
    running=false;
  }
};
