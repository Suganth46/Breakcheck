import React, { useId } from 'react';

export function validateField(value, label, maxLength, email = false) {
  const text = value.trim();
  if (!text) return `Enter ${label.toLowerCase()}.`;
  if (text.length > maxLength) return `${label} must be at most ${maxLength} characters.`;
  if (text.includes('\u0000') || new TextDecoder().decode(new TextEncoder().encode(text)) !== text) {
    return `${label} must contain valid text.`;
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) return 'Enter a valid email address.';
  return '';
}

export function FormField({ label, hint, error, ...inputProps }) {
  const id = useId();
  return <div className="form-field">
    <label htmlFor={id}>{label}</label>
    <input {...inputProps} id={id} aria-invalid={Boolean(error)}
      aria-describedby={`${id}-hint${error ? ` ${id}-error` : ''}`} />
    <p id={`${id}-hint`} className="help">{hint}</p>
    <p id={`${id}-error`} className="field-error" role={error ? "alert" : undefined}>{error || ""}</p>
  </div>;
}
