import { createServer } from 'node:http';
import { GoogleGenerativeAI } from '@google/generative-ai';

const port = Number(process.env.PORT || 4000);
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const googleApiKey = process.env.GOOGLE_API_KEY;

if (!supabaseUrl || !supabaseServiceRoleKey || !googleApiKey) {
  console.warn('Missing env vars: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, GOOGLE_API_KEY');
}

const genAI = new GoogleGenerativeAI(googleApiKey || '');
const embeddingModel = genAI.getGenerativeModel({ model: 'text-embedding-004' });
const answerModel = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });

function chunkText(text, chunkSize = 1000, overlap = 150) {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const chunks = [];
  let start = 0;

  while (start < cleaned.length) {
    const end = Math.min(start + chunkSize, cleaned.length);
    chunks.push(cleaned.slice(start, end));
    if (end >= cleaned.length) break;
    start += chunkSize - overlap;
  }

  return chunks.filter((c) => c.length > 80);
}

async function createEmbedding(text) {
  const result = await embeddingModel.embedContent(text);
  return result.embedding.values;
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  });
  res.end(JSON.stringify(payload));
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

async function supabaseInsertDocument(row) {
  const response = await fetch(`${supabaseUrl}/rest/v1/documents`, {
    method: 'POST',
    headers: {
      apikey: supabaseServiceRoleKey,
      Authorization: `Bearer ${supabaseServiceRoleKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    },
    body: JSON.stringify(row),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Supabase insert failed: ${text}`);
  }
}

async function matchDocuments(queryEmbedding, knowledgeBase) {
  const response = await fetch(`${supabaseUrl}/rest/v1/rpc/match_documents`, {
    method: 'POST',
    headers: {
      apikey: supabaseServiceRoleKey,
      Authorization: `Bearer ${supabaseServiceRoleKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      query_embedding: queryEmbedding,
      filter_knowledge_base: knowledgeBase,
      match_threshold: 0.2,
      match_count: 6,
    }),
  });

  const data = await response.json();
  if (!response.ok) throw new Error(data.message || 'Supabase match failed');
  return data;
}

const server = createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 200, { ok: true });

  if (req.method === 'GET' && req.url === '/health') {
    return sendJson(res, 200, { ok: true, service: 'hindi-rag-support-assistant' });
  }

  if (req.method === 'POST' && req.url === '/api/upload') {
    try {
      const { fileName, fileText, knowledgeBase = 'default_faq' } = await readBody(req);
      if (!fileText?.trim()) return sendJson(res, 400, { error: 'fileText is required' });

      const chunks = chunkText(fileText);
      for (let i = 0; i < chunks.length; i += 1) {
        const embedding = await createEmbedding(chunks[i]);
        await supabaseInsertDocument({
          knowledge_base: knowledgeBase,
          file_name: fileName || 'uploaded_document.txt',
          chunk_index: i,
          content: chunks[i],
          embedding,
        });
      }

      return sendJson(res, 200, {
        message: 'Document indexed successfully',
        fileName: fileName || 'uploaded_document.txt',
        chunkCount: chunks.length,
      });
    } catch (error) {
      return sendJson(res, 500, { error: error.message || 'Upload/index failed' });
    }
  }

  if (req.method === 'POST' && req.url === '/api/ask') {
    try {
      const { question, knowledgeBase = 'default_faq' } = await readBody(req);
      if (!question?.trim()) return sendJson(res, 400, { error: 'question is required' });

      const queryEmbedding = await createEmbedding(question);
      const matches = await matchDocuments(queryEmbedding, knowledgeBase);

      if (!matches.length) {
        return sendJson(res, 200, {
          answer: 'मुझे इस सवाल का जवाब देने के लिए पर्याप्त संदर्भ नहीं मिला। कृपया संबंधित FAQ upload करें।',
          sources: [],
        });
      }

      const context = matches.map((m, i) => `Source ${i + 1} (${m.file_name}): ${m.content}`).join('\n\n');
      const prompt = `तुम एक Hindi customer support assistant हो। केवल दिए गए context से जवाब दो। अगर जवाब नहीं है तो साफ बताओ।\n\nUser Question: ${question}\n\nContext:\n${context}`;
      const result = await answerModel.generateContent(prompt);
      const answer = result.response.text();

      return sendJson(res, 200, { answer, sources: matches });
    } catch (error) {
      return sendJson(res, 500, { error: error.message || 'Answer generation failed' });
    }
  }

  return sendJson(res, 404, { error: 'Not found' });
});

server.listen(port, () => {
  console.log(`Server running on http://localhost:${port}`);
});
