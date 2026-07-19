@echo off
echo === REGISTER ===
curl.exe -s -X POST "http://localhost:5000/api/auth/register" -H "Content-Type: application/json" -d "{\"username\":\"alice\",\"email\":\"[email protected]\",\"password\":\"pass123\"}" -w "\nHTTP=%{http_code}\n"
echo.
echo === LOGIN ===
curl.exe -s -X POST "http://localhost:5000/api/auth/login" -H "Content-Type: application/json" -d "{\"email\":\"[email protected]\",\"password\":\"pass123\"}" -w "\nHTTP=%{http_code}\n"
echo.
echo === CREATE POST (with cookie) ===
for /f "tokens=*" %%a in ('curl.exe -s -X POST "http://localhost:5000/api/auth/login" -H "Content-Type: application/json" -d "{\"email\":\"[email protected]\",\"password\":\"pass123\"}" -c cookies.txt') do set LOGINRES=%%a
curl.exe -s -X POST "http://localhost:5000/api/posts/create" -H "Content-Type: application/json" -b cookies.txt -d "{\"title\":\"Hello World\",\"desc\":\"This is my first post\",\"username\":\"alice\",\"userId\":\"1\",\"categories\":[\"test\"]}" -w "\nHTTP=%{http_code}\n"
echo.
echo === GET POSTS ===
curl.exe -s "http://localhost:5000/api/posts/" -w "\nHTTP=%{http_code}\n"