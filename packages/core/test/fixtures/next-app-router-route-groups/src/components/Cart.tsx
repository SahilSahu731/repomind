"use client";
import { useState } from "react";
import type { CartItem } from "@/lib/cart";
import { formatPrice } from "../lib/format";
export function Cart() { const [items] = useState<CartItem[]>([]); return <div>{items.map((i) => formatPrice(i.price))}</div>; }
