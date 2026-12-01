import { share } from '../../_lib/api.js';
export const onRequestGet = ({ request, env, params }) => share(env, new URL(request.url), params.id, 'collection');
