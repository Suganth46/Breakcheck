import React, { useRef } from "react";

export function RowMenu({ label, children }) {
  const menu = useRef(null);

  function close() {
    menu.current.open = false;
    menu.current.querySelector("summary").focus();
  }

  return (
    <details
      className="row-menu"
      ref={menu}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          close();
        }
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          event.currentTarget.open = false;
        }
      }}
    >
      <summary aria-label={label} title={label}>
        <span aria-hidden="true">⋯</span>
      </summary>
      <div className="row-menu-actions" onClick={(event) => {
        if (event.target.closest("button")) close();
      }}>
        {children}
      </div>
    </details>
  );
}
