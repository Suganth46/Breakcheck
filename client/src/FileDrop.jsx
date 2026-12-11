import React, { useEffect, useId, useRef, useState } from "react";
import { fileSize } from "./uploadFiles";

export function FileDrop({ inputName, label, accept, disabled, validate, onSelected }) {
  const id = useId();
  const input = useRef(null);
  const revision = useRef(0);
  const [file, setFile] = useState(null);
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const [dragging, setDragging] = useState(false);
  useEffect(() => () => { revision.current += 1; }, []);

  async function select(files) {
    if (disabled || !files?.length) return;
    const current = ++revision.current;
    setFile(files[0]);
    setError("");
    onSelected(null);
    if (files.length !== 1) {
      setChecking(false);
      setError("Choose one file at a time.");
      return;
    }
    setChecking(true);
    try {
      const result = await validate(files[0]);
      // A slower read must never replace a newer selection.
      if (current === revision.current) onSelected(files[0], result);
    } catch (error) {
      if (current === revision.current) setError(error.message);
    } finally {
      if (current === revision.current) setChecking(false);
    }
  }

  return (
    <div className={`file-drop${dragging ? " dragging" : ""}${disabled ? " disabled" : ""}`}
      role="group" aria-labelledby={`${id}-label`}
      onDragOver={(event) => {
        event.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        select(event.dataTransfer.files);
      }}>
      <span id={`${id}-label`} className="file-drop-label">{label}</span>
      <p className="help" id={`${id}-help`}>Drop one file here, or choose a file. Maximum 2 MB.</p>
      <input ref={input} id={id} type="file" name={inputName} accept={accept}
        className="file-drop-input" tabIndex={-1}
        aria-label={label} aria-describedby={`${id}-help ${id}-status`}
        aria-invalid={Boolean(error)} disabled={disabled}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          return select(files);
        }} />
      <button type="button" className="secondary" disabled={disabled}
        aria-label={`Choose ${label}`} aria-describedby={`${id}-help ${id}-status`}
        onClick={() => input.current.click()}>Choose file</button>
      <div id={`${id}-status`}>
        {file && <p className="file-selection">{file.name} · {fileSize(file.size)}</p>}
        {checking && <p role="status">Checking file…</p>}
        {error && <p role="alert" className="error">{error}</p>}
        {file && !checking && !error && <p role="status" className="help">File checked.</p>}
      </div>
    </div>
  );
}
