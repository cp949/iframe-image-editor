import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { HostTestApp } from "./HostTestApp";
import "./globals.css";

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("host-test root element가 없습니다.");
createRoot(rootElement).render(
  <StrictMode>
    <HostTestApp />
  </StrictMode>,
);
