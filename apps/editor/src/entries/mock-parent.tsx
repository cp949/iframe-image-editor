import "../browserCompat/polyfills";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { MockParentApp } from "../mock-parent/MockParentApp";
import "../globals.css";

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("mock-parent root element가 없습니다.");
createRoot(rootElement).render(
  <StrictMode>
    <MockParentApp />
  </StrictMode>,
);
