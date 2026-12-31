# The deck, for a server at home (see "Deck on a server" in the README).
# Built with the repository as its context (compose.yaml says so); what of it is sent to
# Docker is said in deck.Dockerfile.dockerignore.
# The base image is pinned by its digest, so a rebuild gets the very image that was looked at:
# node:22.23.5-alpine. There are no dependencies to install: the image is Node and the code.
FROM node:22.23.5-alpine@sha256:4e5e4d771c83a7427bf92fa7706b43a3bb0e0374ff2583319a4af2e46e05e694

WORKDIR /app
COPY package.json ./
COPY src ./src
COPY public ./public

# In a container the deck has to answer on all of the container's addresses; which of the
# server's addresses that reaches is said where the port is published (compose.yaml).
ENV NODE_ENV=production DECK_HOST=0.0.0.0 PORT=3300
EXPOSE 3300
# Not as root.
USER node
CMD ["node", "src/main.js"]
