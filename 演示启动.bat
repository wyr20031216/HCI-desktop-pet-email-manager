@echo off
chcp 65001 >nul
cd /d %~dp0
title MailPet 演示
node start-demo.mjs
pause
