"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Check, Cpu, KeyRound, LoaderCircle, ShieldCheck } from "lucide-react";
import type { PublicConfig } from "@/lib/ai-config";
import css from "./ai-config.module.css";

export default function AIConfig({ config }: { config: PublicConfig }) {
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const router = useRouter();

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const remove = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "remove";
    if (remove && !window.confirm("Remove the saved Groq key and use the environment key?")) return;
    setSaving(true);
    setError("");
    setStatus("");
    const key = String(data.get("key") || "").trim();
    (form.elements.namedItem("key") as HTMLInputElement).value = "";
    try {
      const response = await fetch("/staff/ai-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: remove ? config.model : data.get("model"),
          key: remove ? undefined : key || undefined,
          remove,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error);
        return;
      }
      if (remove) form.reset();
      setStatus(remove ? "Saved key removed." : "Settings saved.");
      router.refresh();
    } catch {
      setError("Couldn’t confirm the change. Refresh to check the saved settings.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <form className={css.panel} onSubmit={save} autoComplete="off">
      <div className={css.heading}>
        <span>
          <Cpu size={21} />
        </span>
        <div>
          <h2>Groq assistant</h2>
          <p>Changes apply to the next AI reply.</p>
        </div>
      </div>
      <fieldset disabled={saving}>
        <legend>Free plan models</legend>
        <div className={css.models} key={config.model}>
          {config.models.map((model) => (
            <label key={model}>
              <input type="radio" name="model" value={model} defaultChecked={model === config.model} />
              <span>
                <b>{model.endsWith("120b") ? "GPT-OSS 120B" : "GPT-OSS 20B"}</b>
                <small>
                  {model.endsWith("120b") ? "For more complex questions" : "For faster, everyday replies"}
                </small>
              </span>
            </label>
          ))}
        </div>
        <p>Usage limits and billing depend on your Groq plan.</p>
        <div className={css.key}>
          <label htmlFor="groq-key">
            <KeyRound size={16} />
            {config.custom ? "Replace Groq API key" : "Add a Groq API key"}
          </label>
          <input
            id="groq-key"
            type="password"
            name="key"
            autoComplete="new-password"
            maxLength={184}
            placeholder={config.custom ? "Leave blank to keep the saved key" : "gsk_…"}
            spellCheck={false}
          />
          <p>New keys are verified with Groq and encrypted before storage.</p>
        </div>
        <div className={css.note}>
          <ShieldCheck size={19} />
          <div>
            <b>
              {config.custom
                ? "Saved key active"
                : config.fallback
                  ? "Environment key active"
                  : "No active key"}
            </b>
            <p>
              {config.unreadable
                ? "The saved key can’t be read. Replace it or remove it."
                : !config.fallback
                  ? "Set GROQ_API_KEY on the server to enable fallback."
                  : config.custom
                    ? "If Groq rejects the saved key or rate-limits it, the assistant retries with the environment key. Keys in one organization share limits."
                    : "The assistant uses the server’s GROQ_API_KEY until you add a key."}
            </p>
          </div>
        </div>
        <div className={css.actions}>
          <button value="save">
            {saving ? <LoaderCircle size={17} className="spinning" /> : <Check size={17} />} Save settings
          </button>
          {(config.custom || config.unreadable) && config.fallback && (
            <button value="remove">Remove saved key</button>
          )}
          <span role="status">{status}</span>
        </div>
        {error && <p role="alert">{error}</p>}
      </fieldset>
    </form>
  );
}
