import logo from "~/assets/logo.svg";
import { useCounter } from "~/hooks/useCounter";
export default function App() { const n = useCounter(); return <img src={logo} alt={String(n)} />; }
