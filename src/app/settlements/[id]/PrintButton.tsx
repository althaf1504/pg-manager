"use client";
export default function PrintButton() {
  return <button className="p" onClick={() => window.print()}>Print or save as PDF</button>;
}
