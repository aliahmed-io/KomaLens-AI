import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../styles/komalens.css";
import { DemoReaderApp } from "./DemoReaderApp";

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <DemoReaderApp />
    </StrictMode>,
  );
}
