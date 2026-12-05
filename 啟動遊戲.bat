@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ===================================================
echo   G -0.0 怪獸大決戰 - 本機 HTTP 伺服器啟動器
echo   (解決直接雙擊 HTML 被瀏覽器 CORS 封鎖 HDRI / GLB 問題)
echo ===================================================
echo 正在啟動本機伺服器 http://127.0.0.1:8080 ...
start "" "http://127.0.0.1:8080/index.html"
node -e "const http=require('http'),fs=require('fs'),path=require('path');const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.mp3':'audio/mpeg','.m4a':'audio/mp4','.json':'application/json','.hdr':'application/octet-stream','.glb':'model/gltf-binary'};http.createServer((req,res)=>{const u=(req.url||'/').split('?')[0];const f=path.join(process.cwd(),u==='/'?'index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){res.writeHead(404);res.end('Not Found');return;}res.writeHead(200,{'Content-Type':mime[path.extname(f)]||'application/octet-stream','Cache-Control':'no-cache'});fs.createReadStream(f).pipe(res);}).listen(8080,'127.0.0.1',()=>console.log('伺服器運作中：http://127.0.0.1:8080/index.html (關閉此視窗即可停止)'));"
pause
