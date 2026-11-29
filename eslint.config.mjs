import { FlatCompat } from "@eslint/eslintrc";
export default new FlatCompat({ baseDirectory: process.cwd() }).extends("next/core-web-vitals", "next/typescript");
