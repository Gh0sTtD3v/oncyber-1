import { api } from "@utils/rpc/server";
import { authorize } from "./authorize";
import { exchange } from "./exchange";
import { claim } from "./claim";

const CliService = {
    cors: true,
    auth: false,

    authorize,
    exchange,
    claim,
};

export default api(CliService);
