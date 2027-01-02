import type { AppResourceFunc } from "@k2/cdk-lib";

import { NetworkPolicy } from "./components/network-policy.js";
import { Server } from "./components/server/index.js";

export const createAppResources: AppResourceFunc = app => {
  new NetworkPolicy(app, "network-policy");
  new Server(app, "server");
};
