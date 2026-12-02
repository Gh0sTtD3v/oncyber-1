import styled from "styled-components";
import { gameKey } from "@styles/brand/game";

/** A key as the HUD draws it: a white disc, a pill when the name is long. */
export const Key = styled.kbd`
    ${gameKey}
`;
