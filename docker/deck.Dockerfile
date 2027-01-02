# Digital Deck, for a server at home (see "Digital Deck on a server" in the README).
# Built with the repository as its context (compose.yaml says so); what of it is sent to
# Docker is said in deck.Dockerfile.dockerignore.
# The base image is pinned by its digest, so a rebuild gets the very image that was looked at:
# node:22.23.5-alpine. The app has no dependencies to install: the image is Node, the code,
# and the one tool below.
FROM node:22.23.5-alpine@sha256:4e5e4d771c83a7427bf92fa7706b43a3bb0e0374ff2583319a4af2e46e05e694

# What converts the pictures that a browser cannot show: ImageMagick, with its parts that
# read HEIC and RAW and the one that writes JPEG; and, for a picture that is rotated to
# be written anew, the one for WebP (that for HEIC writes HEIC and AVIF too). A container sees none of the server's
# own programs, so the tool has to be in the image. It comes from the repository of the
# Alpine release that the base image is of, signed by Alpine; its version is the one that
# release has at the time of the build, and is not pinned.
RUN apk add --no-cache imagemagick imagemagick-jpeg imagemagick-heic imagemagick-raw imagemagick-webp

WORKDIR /app
COPY package.json ./
COPY src ./src
COPY public ./public

# In a container Digital Deck has to answer on all of the container's addresses; which of the
# server's addresses that reaches is said where the port is published (compose.yaml).
ENV NODE_ENV=production DECK_HOST=0.0.0.0 PORT=3300
EXPOSE 3300
# Not as root.
USER node
CMD ["node", "src/main.js"]
