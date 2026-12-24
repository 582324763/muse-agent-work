import animate from "tailwindcss-animate";

/** @type {import("tailwindcss").Config} */
const config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {}
  },
  plugins: [animate]
};

export default config;
