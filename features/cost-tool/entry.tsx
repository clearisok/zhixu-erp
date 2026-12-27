import { createRoot } from "react-dom/client";
import { CostDesk } from "./desk";
import { CostWorkspace } from "./main";
import "../../app/globals.css";
import "../../app/quote-center/quote-center.css";
import "../../app/foundation.css";
import "../../app/next-desk.css";
import "./cost.css";
import "./desk.css";
createRoot(document.getElementById("root")!).render(
  <CostWorkspace
    Frame={window.location.pathname === "/zhixu" ? CostDesk : undefined}
  />,
);
