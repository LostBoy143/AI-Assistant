# Hindi AI Support Assistant (RAG MVP)

This repository now contains a fresh MVP for a **Hindi support assistant** using a RAG pipeline:

1. User uploads FAQ/document (`txt` / `md`)
2. Backend creates chunks
3. Chunks are embedded with Google `gemini-embedding-001`
4. Embeddings are stored in **Supabase Postgres + pgvector**
5. User asks support question
6. Backend retrieves relevant chunks using vector similarity and generates final Hindi answer with Gemini

## Tech Stack

- Frontend: React + Vite
- Backend: Node.js + Fastify
- Vector store: Supabase Postgres + pgvector
- Models: Google Gemini (`gemini-embedding-001`, `gemini-2.5-flash`)

## 1) Setup Supabase

Run `supabase.sql` in your Supabase SQL editor.

## 2) Configure environment

Create a `.env` file (copy from `.env.example`) and set these variables:

- `PORT` (default `4000`)
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `GOOGLE_API_KEY`
- `VITE_API_BASE_URL` (example: `http://localhost:4000`)
- `CORS_ORIGIN` (optional; default `*`)
- `EMBEDDING_MODEL` (optional; default `gemini-embedding-001`)
- `EMBEDDING_DIM` (optional; default `768`, must match Supabase `vector(768)`)
- `ANSWER_MODEL` (optional; default `gemini-2.5-flash`)

## 3) Install dependencies

```bash
npm install
```

## 4) Run backend

```bash
npm run server
```

## 5) Run frontend

```bash
npm run dev
```

Open `http://localhost:5173`.

## API Endpoints

- `GET /health`
- `POST /api/upload` (json: `fileName`, `fileText`, `knowledgeBase`)
- `POST /api/ask` (json: `question`, `knowledgeBase`)

## MVP → SaaS Next Steps

- Add auth + tenant/workspace isolation
- Background indexing queue
- Usage metering + billing
- Admin dashboard + KB management
