# The team server. Build: docker build -t team-sessions . (see README.md for running it)
FROM node:24-alpine
WORKDIR /app
COPY host ./host
COPY server ./server
RUN mkdir /data && chown node /data
ENV BIND=0.0.0.0 DATA=/data
USER node
VOLUME /data
EXPOSE 7420
CMD ["node", "server/main.mjs"]
