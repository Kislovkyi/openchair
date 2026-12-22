import { Bricolage_Grotesque, Instrument_Sans } from "next/font/google";

// Downloaded at build time and served from our own domain, so visitors never contact Google.
const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-bricolage", axes: ["opsz"] });
const text = Instrument_Sans({ subsets: ["latin"], variable: "--font-instrument" });

export const fontVariables = `${display.variable} ${text.variable}`;
