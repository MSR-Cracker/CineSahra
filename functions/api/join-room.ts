import { handleJoinRoomRequest, type JoinEnv } from '../../src/lib/joinCore';

export const onRequest = async (context: { request: Request; env: JoinEnv }) => {
  return handleJoinRoomRequest(context.request, context.env);
};
