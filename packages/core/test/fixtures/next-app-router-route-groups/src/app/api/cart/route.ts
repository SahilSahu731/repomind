import { getCart } from "@/lib/cart";
export async function GET() { return Response.json(await getCart()); }
