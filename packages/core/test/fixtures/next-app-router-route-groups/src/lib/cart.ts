import { db } from "./db";
export interface CartItem { price: number }
export async function getCart(): Promise<CartItem[]> { return db.items(); }
