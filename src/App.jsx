import { useState } from 'react';

const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000';

export default function App() {
  const [kbName, setKbName] = useState('default_faq');
  const [file, setFile] = useState(null);
  const [uploadResult, setUploadResult] = useState(null);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [sources, setSources] = useState([]);
  const [loadingUpload, setLoadingUpload] = useState(false);
  const [loadingAsk, setLoadingAsk] = useState(false);
  const [error, setError] = useState('');

  async function handleUpload(event) {
    event.preventDefault();
    if (!file) return;

    setError('');
    setLoadingUpload(true);
    setUploadResult(null);

    try {
      const fileText = await file.text();
      const response = await fetch(`${API_BASE}/api/upload`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          knowledgeBase: kbName,
          fileName: file.name,
          fileText,
        }),
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Upload failed');
      setUploadResult(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingUpload(false);
    }
  }

  async function handleAsk(event) {
    event.preventDefault();
    if (!question.trim()) return;

    setError('');
    setLoadingAsk(true);
    setAnswer('');
    setSources([]);

    try {
      const response = await fetch(`${API_BASE}/api/ask`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, knowledgeBase: kbName }),
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Question failed');
      setAnswer(data.answer);
      setSources(data.sources || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingAsk(false);
    }
  }

  return (
    <main className="page">
      <h1>Hindi AI Support Assistant (RAG MVP)</h1>
      <p className="subtitle">TXT/MD FAQ upload करें और Hindi में grounded support answers लें.</p>

      <section className="card">
        <h2>1) Knowledge Base Setup</h2>
        <label>
          Knowledge Base Name
          <input value={kbName} onChange={(e) => setKbName(e.target.value)} placeholder="default_faq" />
        </label>
      </section>

      <section className="card">
        <h2>2) Upload FAQ / Document</h2>
        <form onSubmit={handleUpload}>
          <input type="file" accept=".txt,.md" onChange={(e) => setFile(e.target.files?.[0] || null)} />
          <button disabled={loadingUpload || !file} type="submit">
            {loadingUpload ? 'Uploading & Indexing...' : 'Upload and Index'}
          </button>
        </form>
        {uploadResult && (
          <p className="success">
            Indexed {uploadResult.chunkCount} chunks from <strong>{uploadResult.fileName}</strong>
          </p>
        )}
      </section>

      <section className="card">
        <h2>3) Ask Support Question (Hindi)</h2>
        <form onSubmit={handleAsk}>
          <textarea
            rows={4}
            placeholder="उदाहरण: मेरा refund कब आएगा?"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
          />
          <button disabled={loadingAsk || !question.trim()} type="submit">
            {loadingAsk ? 'Thinking...' : 'Ask Assistant'}
          </button>
        </form>

        {answer && (
          <article className="answer-box">
            <h3>Answer</h3>
            <p>{answer}</p>
          </article>
        )}

        {sources.length > 0 && (
          <article className="sources">
            <h3>Retrieved Sources</h3>
            <ul>
              {sources.map((source) => (
                <li key={source.id}>
                  <strong>{source.file_name}</strong> · score {source.distance.toFixed(3)}
                  <p>{source.content}</p>
                </li>
              ))}
            </ul>
          </article>
        )}
      </section>

      {error && <p className="error">Error: {error}</p>}
    </main>
  );
}
