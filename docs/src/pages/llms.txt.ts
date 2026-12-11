import type { APIRoute } from "astro";
import { llmsText } from "../llms";

export const GET: APIRoute = () => llmsText(false);
