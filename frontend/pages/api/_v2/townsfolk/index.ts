/**
 * The townsfolk of the Café Terrace answering visitors who talk to them
 * (features/cafeTerrace/townsfolk.ts, utils/townsfolk/server.ts).
 */
import { api } from "@utils/rpc/server";
import { say } from "./say";

const TownsfolkService = {
    cors: true,
    auth: true,
    say,
};

export default api(TownsfolkService);

export const config = { maxDuration: 20 };
