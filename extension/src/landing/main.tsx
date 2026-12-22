import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "lenis/dist/lenis.css";
import "../styles/komalens.css";
import { LandingApp } from "./LandingApp";

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <LandingApp />
    </StrictMode>,
  );
}
