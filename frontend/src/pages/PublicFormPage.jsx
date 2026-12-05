import React, { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import api from "../utils/api";
import CellEditor from "../components/database/CellEditor";
import "../components/database/database.css";

export default function PublicFormPage() {
  const { token } = useParams();
  const [form, setForm] = useState(null);
  const [answers, setAnswers] = useState({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const path = "/public/forms/" + encodeURIComponent(token);
  useEffect(() => {
    const abort = new AbortController();
    api.get(path, { signal: abort.signal }).then(({data}) => setForm(data.data))
      .catch((error) => { if (!abort.signal.aborted) setError(error.response?.data?.error || error.message); });
    return () => abort.abort();
  }, [path]);
  async function submit(event) {
    event.preventDefault();
    setBusy(true); setError("");
    try { await api.post(path, { cells:answers }); setSubmitted(true); }
    catch (e) { setError(e.response?.data?.error || e.message); }
    finally { setBusy(false); }
  }
  return <main className="max-w-2xl mx-auto px-5 py-12 space-y-5 dark:text-gray-100">
    <h1 className="text-3xl font-bold">{form?.name || "Workspace form"}</h1>
    {error && <p role="alert" className="text-red-600">{error}</p>}
    {submitted ? <p role="status">Your response was submitted.</p> : form && <form onSubmit={submit} className="space-y-5">
      {form.questions.map((question) => <fieldset className="border rounded p-3" key={question.propertyId}>
        <legend className="px-1">{question.label}{question.required && " (required)"}</legend>
        {question.description && <p className="mb-2 text-sm text-gray-500">{question.description}</p>}
        <CellEditor property={question.property} value={answers[question.propertyId]} onChange={(value) => setAnswers((current) => ({...current, [question.propertyId]:value}))} />
      </fieldset>)}
      <button type="submit" className="db-button db-primary" disabled={busy}>{busy ? "Submitting…" : "Submit response"}</button>
    </form>}
  </main>;
}
