import { demoToday } from "./demo-runtime";
import { localMode } from "./local-mode";
import { sample } from "./sample";
export * from "../features/next-desk/model";
const initial = localMode ? "2026-12-22" : sample().today;
export const todayCN = () => demoToday() ?? initial;
