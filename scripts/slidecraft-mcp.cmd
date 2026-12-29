@echo off
rem slidecraft-mcp.cmd -- the launcher's name before the app was renamed to Alledito (ADR-0055).
rem AI apps that registered `slidecraft-mcp` keep working: this hands over to alledito-mcp.cmd, without `call`,
rem so arguments, stdin/stdout and the exit code are that script's own.
"%~dp0alledito-mcp.cmd" %*
