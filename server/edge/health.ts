import { healthy } from "./status.js";
import { scratch } from "./installation.js";
healthy(scratch, process.env.WEAVEOPS_REVISION ?? "").then(
  (ok) => {
    process.exitCode = ok ? 0 : 1;
  },
  () => {
    process.exitCode = 1;
  },
);
