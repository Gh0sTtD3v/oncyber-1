//
import { api } from "@utils/rpc/server";

import { getIntent } from "./getIntent";

import { getWhisper } from "./getWhisper";

import { getScript } from "./getScript";

import { isWhitelisted } from "./whitelist";

import { avatarVoiceSession } from "./avatarVoice";

import { avatarFaces } from "./avatarFaces";

import { avatarText } from "./avatarText";

import {
    botKnowledge,
    deleteBot,
    myBots,
    myOpenAiKey,
    saveBot,
} from "./aiBots";

const AssetService = {
    cors: true,
    auth: true,
    //...
    getWhisper: getWhisper,
    getIntent,
    isWhitelisted: isWhitelisted,

    getScript: getScript,

    avatarVoiceSession,
    avatarFaces,
    avatarText,
    myOpenAiKey,
    myBots,
    saveBot,
    deleteBot,
    botKnowledge,
};

export default api(AssetService);
