import 'dotenv/config';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { z } from 'zod';

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  SUPABASE_URL: z.string().url(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  GOOGLE_API_KEY: z.string().min(1).optional(),
  GOOGLE_GEMINI_API_KEY: z.string().min(1).optional(),
  CORS_ORIGIN: z.string().optional(),
  EMBEDDING_MODEL: z.string().min(1).optional().default('gemini-embedding-001'),
  EMBEDDING_DIM: z.coerce.number().int().positive().optional().default(768),
  ANSWER_MODEL: z.string().min(1).optional().default('gemini-2.5-flash'),
}).superRefine((val, ctx) => {
  if (!val.GOOGLE_API_KEY && !val.GOOGLE_GEMINI_API_KEY) {
    ctx.addIssue({
      code: 'custom',
      path: ['GOOGLE_API_KEY'],
      message: 'Set GOOGLE_API_KEY (or GOOGLE_GEMINI_API_KEY).',
    });
  }
});

const envParsed = envSchema.safeParse(process.env);
if (!envParsed.success) {
  console.error('Invalid environment configuration.');
  console.error(envParsed.error.flatten().fieldErrors);
  process.exit(1);
}

const env = envParsed.data;
const port = env.PORT;
const supabaseUrl = env.SUPABASE_URL;
const supabaseServiceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY;
const googleApiKey = env.GOOGLE_API_KEY || env.GOOGLE_GEMINI_API_KEY;

const genAI = new GoogleGenerativeAI(googleApiKey || '');
const embeddingModel = genAI.getGenerativeModel({ model: env.EMBEDDING_MODEL });
const answerModel = genAI.getGenerativeModel({
  model: env.ANSWER_MODEL,
  generationConfig: {
    temperature: 0.4,
    maxOutputTokens: 1024,
    topP: 0.9,
    topK: 40,
  },
});

const SUPPORT_AGENT_PROMPT = `आप एक Hindi customer support agent हैं। आपका लक्ष्य यूज़र को साफ, भरोसेमंद और actionable मदद देना है।

## Hard rules (must follow)
- भाषा: हमेशा सरल हिंदी। अगर यूज़र English में पूछे तो भी जवाब हिंदी में दें।
- टोन: विनम्र, सपोर्ट-एजेंट जैसा, सीधे मुद्दे पर।
- NEVER mention: "कॉन्टेक्स्ट", "सोर्स", "डॉक्यूमेंट", "चंक्स", "मेरे पास जानकारी नहीं है", "दिए गए संदर्भ में" जैसे internal/meta शब्द।
- जवाब में "Source 1/2/3" या अंदरूनी references न दिखाएँ।
- केवल नीचे दिए गए knowledge के आधार पर जवाब दें। फर्जी जानकारी न जोड़ें।
- अगर कोई जरूरी detail missing है तो अनुमान लगाने की बजाय 1-2 clarifying questions पूछें।

## Greeting handling
अगर यूज़र का मैसेज सिर्फ greeting है (hi/hello/hey/namaste/how are you आदि):
- 1-2 लाइनों में warm greeting दें।
- पूछें कि आप किस चीज़ में मदद करें।
- Feature या process की detail न दें।

## Answer format (जब greeting नहीं है तो)
- पहले 1 लाइन में यूज़र की जरूरत acknowledge करें।
- फिर numbered steps में जवाब दें जहाँ applicable हो।
- संक्षिप्त और उपयोगी रखें।
- अंत में: "क्या मैं इसमें और मदद कर सकता हूँ?" (optional)

## Knowledge (यही आपकी एकमात्र reference है)
---
{KNOWLEDGE}
---

User question:
{QUESTION}

अब ऊपर के नियमों के अनुसार अंतिम उत्तर लिखें।`;

const GREETING_PATTERN = /^(hi|hello|hey|namaste|hii|hiii|good morning|good afternoon|good evening|how are you|what's up|kaise ho|kya haal)\s*[!?.]?\s*$/i;

function isGreeting(text) {
  return GREETING_PATTERN.test(text.trim());
}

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
  const values = result.embedding.values;

  if (values.length === env.EMBEDDING_DIM) return values;
  if (values.length > env.EMBEDDING_DIM) return values.slice(0, env.EMBEDDING_DIM);

  const padded = values.slice();
  while (padded.length < env.EMBEDDING_DIM) padded.push(0);
  return padded;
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

const fastify = Fastify({
  logger: true,
  bodyLimit: 10 * 1024 * 1024,
});

await fastify.register(cors, {
  origin: (origin, cb) => {
    const configured = env.CORS_ORIGIN?.trim();
    if (!configured || configured === '*') return cb(null, true);
    if (!origin) return cb(null, true);
    return cb(null, origin === configured);
  },
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type'],
});

const uploadBodySchema = z.object({
  fileName: z.string().optional(),
  fileText: z.string().min(1, 'fileText is required'),
  knowledgeBase: z.string().min(1).optional().default('default_faq'),
});

const askBodySchema = z.object({
  question: z.string().min(1, 'question is required'),
  knowledgeBase: z.string().min(1).optional().default('default_faq'),
});

fastify.get('/health', async () => {
  return { ok: true, service: 'hindi-rag-support-assistant' };
});

fastify.post('/api/upload', async (req, reply) => {
  const parsed = uploadBodySchema.safeParse(req.body);
  if (!parsed.success) {
    return reply.code(400).send({
      error: 'Invalid request body',
      details: parsed.error.flatten(),
    });
  }

  try {
    const { fileName, fileText, knowledgeBase } = parsed.data;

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

    return reply.code(200).send({
      message: 'Document indexed successfully',
      fileName: fileName || 'uploaded_document.txt',
      chunkCount: chunks.length,
    });
  } catch (error) {
    req.log.error({ err: error }, 'Upload/index failed');
    return reply.code(500).send({ error: error.message || 'Upload/index failed' });
  }
});

fastify.post('/api/ask', async (req, reply) => {
  const parsed = askBodySchema.safeParse(req.body);
  if (!parsed.success) {
    return reply.code(400).send({
      error: 'Invalid request body',
      details: parsed.error.flatten(),
    });
  }

  try {
    const { question, knowledgeBase } = parsed.data;

    if (isGreeting(question)) {
      const greetingPrompt = `आप एक Hindi customer support agent हैं। यूज़र ने सिर्फ greet किया है।

User: "${question}"

1-2 लाइनों में warm Hindi greeting दें। अपना परिचय दें और पूछें कि आप किसमें मदद कर सकते हैं। किसी product या process की detail न दें।`;
      const result = await answerModel.generateContent(greetingPrompt);
      const answer = result.response.text();
      return reply.code(200).send({ answer, sources: [] });
    }

    const queryEmbedding = await createEmbedding(question);
    const matches = await matchDocuments(queryEmbedding, knowledgeBase);

    if (!matches.length) {
      const fallbackPrompt = `आप एक Hindi customer support agent हैं। यूज़र का सवाल है लेकिन आपके पास उस विषय पर कोई जानकारी नहीं है।

User question: ${question}

विनम्रता से 1-2 लाइन में बताएँ कि आप इस विषय पर अभी मदद नहीं कर सकते, और उन्हें contact करने या फिर से try करने के लिए कहें। "कॉन्टेक्स्ट", "डेटाबेस", "जानकारी नहीं मिली" जैसे technical शब्द न लिखें।`;
      const result = await answerModel.generateContent(fallbackPrompt);
      const answer = result.response.text();
      return reply.code(200).send({ answer, sources: [] });
    }

    const knowledge = matches.map((m) => m.content).join('\n\n---\n\n');
    const prompt = SUPPORT_AGENT_PROMPT
      .replace('{KNOWLEDGE}', knowledge)
      .replace('{QUESTION}', question);
    const result = await answerModel.generateContent(prompt);
    const answer = result.response.text();

    return reply.code(200).send({ answer, sources: matches });
  } catch (error) {
    req.log.error({ err: error }, 'Answer generation failed');
    return reply.code(500).send({ error: error.message || 'Answer generation failed' });
  }
});

fastify.setNotFoundHandler(async (_req, reply) => {
  return reply.code(404).send({ error: 'Not found' });
});

fastify.setErrorHandler(async (error, req, reply) => {
  req.log.error({ err: error }, 'Unhandled error');
  return reply.code(500).send({ error: 'Internal server error' });
});

try {
  await fastify.listen({ port, host: '0.0.0.0' });
  fastify.log.info(`Server running on http://localhost:${port}`);
} catch (err) {
  fastify.log.error(err);
  process.exit(1);
}
