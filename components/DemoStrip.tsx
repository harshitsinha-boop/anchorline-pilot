import { isMock } from "@/lib/config/env";
import s from "./ui.module.css";
export function DemoStrip() { return isMock() ? <div className={s.demo} role="note"><strong>Demonstration data.</strong> A fictional market, with no real prices, news or account.</div> : null; }
