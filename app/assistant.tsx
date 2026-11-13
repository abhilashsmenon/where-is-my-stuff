"use client";

import { useState, type FormEvent } from "react";
import { MessageCircle, Send } from "lucide-react";
import { type Entry } from "../lib/inventory";
import { answerInventory } from "../lib/qna";
import { EntryList, Modal } from "./ui";

export default function InventoryAssistant({ entries, today, open, close }: {
  entries: Entry[]; today: string; open: (id: string) => void; close: () => void;
}) {
  const [question, setQuestion] = useState("");
  const [questions, setQuestions] = useState<string[]>([]);
  const examples = ["Where are the gloves?", "What’s inside the blue suitcase?", "What is marked to sell?", "Which food is due soon?"];
  function ask(value: string) {
    if (!value.trim()) return;
    setQuestions(previous => [...previous.slice(-9), value.trim().slice(0, 500)]);
    setQuestion("");
  }
  function submit(event: FormEvent) { event.preventDefault(); ask(question); }
  return <Modal title="Ask your inventory" close={close}>
    <p className="muted">Find locations, contents, quantities, food dates, and declutter flags using your saved records.</p>
    <div className="question-examples">{examples.map(example => <button className="button secondary mini" key={example} onClick={() => ask(example)}>{example}</button>)}</div>
    <div className="conversation" aria-live="polite">{questions.map((value, index) => {
      const answer = answerInventory(entries, value, today);
      return <section className="chat-turn" key={index}>
        <p className="question-bubble">{value}</p>
        <div className="answer-bubble"><MessageCircle size={16} /><p>{answer.text}</p></div>
        {answer.entries.length > 0 && <EntryList entries={answer.entries} all={entries} open={id => { close(); open(id); }} />}
      </section>;
    })}</div>
    <form className="form-stack question-form" onSubmit={submit}>
      <label>Your question<input autoFocus required maxLength={500} value={question} placeholder="Where are my batteries?" onChange={event => setQuestion(event.target.value)} /></label>
      <button className="button primary"><Send size={16} /> Ask</button>
    </form>
    <p className="muted assistant-note">Understands common inventory questions. Answers use the records available in this session. No AI service or token charges.</p>
  </Modal>;
}
