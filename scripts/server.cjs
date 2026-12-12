import("./api/backend/server.js").then(({ startServer }) => {
  startServer(__dirname, `${__dirname}/web`, Number(process.env.PORT ?? "3000"));
});
