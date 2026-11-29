import * as React from "react";
export interface ButtonProps { label: string }
export function Button(p: ButtonProps) { return <button>{p.label}</button>; }
