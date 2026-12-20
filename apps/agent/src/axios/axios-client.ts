import axios from "axios"
import z from "zod";


const backendUrl = process.env.BACKEND_URL?.trim();
const agentSecret = process.env.AGENT_SECRET?.trim();

if (!backendUrl || !agentSecret) {
  throw new Error("BACKEND_URL and AGENT_SECRET are required");
}


export const sandboxApi =  axios.create({
  baseURL: new URL (
    "/api/v1/internal/sandbox",
    backendUrl
  ).href,

  headers: {
    Authorization: `Bearer ${agentSecret}`,
  },

  maxRedirects: 0,
  timeout: 135_000
})


