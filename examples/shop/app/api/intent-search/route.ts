import { events } from "@/search/server";

/** What visitors open and put in their cart, from <HitLink> and sendEvent(). */
export const POST = events.handler();
