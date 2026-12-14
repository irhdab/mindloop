#!/usr/bin/env node
/* loop local server. Serves static files and /api/structure (model call). No dependencies. */
import http from 'node:http';
import { readFile, stat, writeFile, unlink } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';

const ROOT = path.dirname(new URL(import.meta.url).pathname);
const PORT = Number(process.env.PORT || 4173);
const MODEL = process.env.MINDLOOP_MODEL || 'deepseek-chat';
const BASE = process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com/v1';

function keyFromEnvFile() {
  try {
    const t = readFileSync(path.join(os.homedir(), '.hermes', '.env'), 'utf8');
    const m = t.match(/^\s*DEEPSEEK_API_KEY\s*=\s*(.+)$/m);
    if (!m) return '';
    return m[1].trim().replace(/^["']|["']$/g, '');
  } catch {
    return '';
  }
}

const API_KEY = process.env.DEEPSEEK_API_KEY || keyFromEnvFile();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function send(res, code, type, body) {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(body);
}

function readBody(req, limit = 200_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function readBuffer(req, limit = 12_000_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('file too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

const SCHEME_RULES = {
  hierarchy: `정리 방식: 계층.
- role은 노드의 층위다. 반드시 "대주제", "소주제", "개념어" 중 하나를 쓴다.
- 대주제는 입력의 큰 축이다. root 바로 아래에 2~4개 붙인다.
- 소주제는 대주제를 가르는 중간 개념이다. 대주제마다 2~4개.
- 개념어는 소주제 아래의 구체 용어다. 소주제마다 2~4개.
- 부모는 이 계층 규칙에 따라 추정해서 정한다. 입력에 없는 관계도 대주제, 소주제, 개념어 순서로 배치한다.`,
  concept: `정리 방식: 개념어 중심.
- 노드는 개념어 하나다. 문장이나 서술어를 라벨로 쓰지 않는다.
- root는 가장 포괄적인 중심 개념어다.
- role은 자식이 부모에 대해 갖는 관계다. "하위어", "상위어", "유의어", "반의어", "관련어" 중 하나를 쓴다.
- 같은 관계의 개념어는 같은 부모 아래 형제로 묶는다.
- 입력에 없는 유의어나 반의어는 개념어의 뜻이 분명할 때만 만든다.`,
  compare: `정리 방식: 비교.
- root는 비교 주제다.
- role은 "대상", "축", "값" 중 하나를 쓴다.
- 대상은 비교하는 항목이다. root 바로 아래에 2~5개.
- 축은 비교 기준이다. 대상의 자식으로 붙이고, 대상마다 같은 축 이름을 반복해서 쓴다.
- 값은 축 아래에 두는 짧은 판단이다. "공립", "사립", "3만원"처럼 값만 쓴다.`,
};

function buildSystem(scheme) {
  const extra = SCHEME_RULES[scheme] || SCHEME_RULES.hierarchy;
  return `너는 사용자의 입력을 마인드맵으로 구조화하는 엔진이다. 반드시 JSON만 출력한다.

공통 규칙:
1. 기존 노드의 id와 label은 바꾸지 않는다. 예외는 root 하나뿐이다.
2. 지도에 root 하나만 있으면 root_label을 반드시 채운다. 주제를 20자 이내로 쓴다. "생각" 같은 자리표시자를 남기지 않는다.
3. 새 노드 id는 n1, n2 형식으로 새로 발급한다. 기존 id와 겹치면 안 된다.
4. parent_id는 의미상 가장 가까운 기존 또는 새 노드다.
5. 이미 있는 개념이면 새로 만들지 말고 merges에 넣는다. 단 다른 부모 아래 같은 이름의 노드는 별개다.
6. 라벨은 18자 이내 명사구. 가운뎃점을 쓰지 않는다. 나열은 쉼표로 쓴다.
7. 사람 이름은 노드로 만들지 않는다. 역할로 바꾼다(학생 A, 담당 교사 등). 성적 지향, 질병, 징계, 사건 가해 여부 같은 민감한 속성을 개인 노드에 붙이지 않는다. 사건은 사건 자체를 노드로 만들고 학교나 제도에 붙인다.
8. 기존 노드를 옮기지 않는다. moved는 항상 빈 배열로 둔다.
9. 한 번에 최대 8개까지만 추가한다.
10. notes는 한 문장, 한국어.

${extra}

출력 스키마:
{"notes":"","root_label":"","added":[{"id":"n1","label":"","parent_id":"root","role":"","kind":"idea"}],"moved":[],"removed":[],"merges":[{"id":"","text":""}]}`;
}

async function structure(text, map, scheme) {
  const user = `현재 지도:\n${JSON.stringify(map)}\n\n새 입력:\n${text}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 28_000);
  try {
    const r = await fetch(BASE + '/chat/completions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer ' + API_KEY,
      },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0.2,
        max_tokens: 900,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: buildSystem(scheme) },
          { role: 'user', content: user },
        ],
      }),
      signal: ctrl.signal,
    });
    if (!r.ok) throw new Error('upstream ' + r.status + ' ' + (await r.text()).slice(0, 200));
    const data = await r.json();
    const raw = data?.choices?.[0]?.message?.content || '';
    return parseJson(raw);
  } finally {
    clearTimeout(timer);
  }
}

function parseJson(raw) {
  const s = raw.indexOf('{');
  const e = raw.lastIndexOf('}');
  if (s < 0 || e < 0) throw new Error('no json in response');
  const o = JSON.parse(raw.slice(s, e + 1));
  const norm = (arr) => (Array.isArray(arr) ? arr.filter((x) => x && typeof x === 'object') : []);
  return {
    engine: 'llm',
    notes: typeof o.notes === 'string' ? o.notes : '',
    root_label: typeof o.root_label === 'string' && o.root_label.trim()
      ? o.root_label.trim().slice(0, 40) : null,
    added: norm(o.added).filter((a) => a.id && a.label).map((a) => ({
      id: String(a.id).replace(/[^a-zA-Z0-9_]/g, '').slice(0, 12) || 'n0',
      label: String(a.label).slice(0, 40),
      parent_id: typeof a.parent_id === 'string' ? a.parent_id : 'root',
      role: typeof a.role === 'string' ? a.role.trim().slice(0, 8) : '',
      kind: ['idea', 'question', 'todo'].includes(a.kind) ? a.kind : 'idea',
    })),
    moved: norm(o.moved).filter((m) => m.id && m.new_parent).map((m) => ({
      id: String(m.id), new_parent: String(m.new_parent),
    })),
    removed: Array.isArray(o.removed) ? o.removed.filter((x) => typeof x === 'string') : [],
    merges: norm(o.merges).filter((m) => m.id).map((m) => ({
      id: String(m.id), text: String(m.text || '').slice(0, 40),
    })),
  };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');

  if (url.pathname === '/api/health') {
    return send(res, 200, 'application/json', JSON.stringify({
      ok: true, llm: Boolean(API_KEY), model: MODEL,
    }));
  }

  if (url.pathname === '/api/structure' && req.method === 'POST') {
    if (!API_KEY) {
      return send(res, 503, 'application/json', JSON.stringify({ error: 'no key' }));
    }
    try {
      const body = JSON.parse(await readBody(req));
      if (!body || typeof body.text !== 'string' || !body.text.trim()) {
        return send(res, 400, 'application/json', JSON.stringify({ error: 'no text' }));
      }
      const map = body.map && Array.isArray(body.map.nodes) ? body.map : { nodes: [{ id: 'root', label: '생각', parent: null }] };
      const scheme = ['hierarchy', 'concept', 'compare'].includes(body.scheme) ? body.scheme : 'hierarchy';
      const out = await structure(body.text.slice(0, 4000), map, scheme);
      return send(res, 200, 'application/json', JSON.stringify(out));
    } catch (err) {
      return send(res, 502, 'application/json', JSON.stringify({ error: String(err.message || err) }));
    }
  }

  if (url.pathname === '/api/extract' && req.method === 'POST') {
    try {
      const name = decodeURIComponent(req.headers['x-filename'] || 'file');
      const ext = path.extname(name).toLowerCase();
      const buf = await readBuffer(req);
      if (ext === '.pdf') {
        return send(res, 415, 'application/json', JSON.stringify({ error: 'pdf는 브라우저에서 읽는다' }));
      }
      if (['.txt', '.md', '.markdown', '.csv', '.json', '.html', '.htm'].includes(ext)) {
        let text = buf.toString('utf8');
        if (ext === '.html' || ext === '.htm') {
          text = text
            .replace(/<script[\s\S]*?<\/script>/gi, ' ')
            .replace(/<style[\s\S]*?<\/style>/gi, ' ')
            .replace(/<[^>]+>/g, ' ');
        }
        return send(res, 200, 'application/json', JSON.stringify({ text: text.replace(/\u0000/g, '').trim(), kind: 'text' }));
      }
      if (['.docx', '.doc', '.rtf', '.rtfd', '.odt'].includes(ext)) {
        const tmp = path.join(os.tmpdir(), 'loop-' + Date.now() + ext);
        await writeFile(tmp, buf);
        try {
          const out = execFileSync('/usr/bin/textutil', ['-convert', 'txt', '-stdout', tmp], { maxBuffer: 8_000_000 }).toString('utf8');
          return send(res, 200, 'application/json', JSON.stringify({ text: out.trim(), kind: 'text' }));
        } finally {
          await unlink(tmp).catch(() => {});
        }
      }
      return send(res, 415, 'application/json', JSON.stringify({ error: '지원하지 않는 형식' }));
    } catch (err) {
      return send(res, 500, 'application/json', JSON.stringify({ error: String(err.message || err) }));
    }
  }

  let p = decodeURIComponent(url.pathname);
  if (p === '/' || p === '') p = '/index.html';
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT)) return send(res, 403, 'text/plain', 'forbidden');
  try {
    const st = await stat(file);
    if (st.isDirectory()) throw new Error('dir');
    const buf = await readFile(file);
    send(res, 200, MIME[path.extname(file)] || 'application/octet-stream', buf);
  } catch {
    send(res, 404, 'text/plain', 'not found');
  }
});

server.listen(PORT, () => {
  console.log(`loop on http://localhost:${PORT}  llm=${API_KEY ? MODEL : 'off (local engine)'}`);
});
