-- One server, one database per service, as in production. fs_generation is last: the health check waits for it.
CREATE DATABASE fs_auth;
CREATE DATABASE fs_chat;
CREATE DATABASE fs_routing;
CREATE DATABASE fs_files;
CREATE DATABASE fs_generation;
