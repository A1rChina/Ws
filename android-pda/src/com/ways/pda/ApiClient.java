package com.ways.pda;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

public final class ApiClient {
    private static String cleanUrl(String baseUrl) {
        String u = baseUrl == null ? "" : baseUrl.trim();
        while (u.endsWith("/")) u = u.substring(0, u.length() - 1);
        return u;
    }

    public static String login(String baseUrl, String name, String password) throws Exception {
        JSONObject req = new JSONObject();
        req.put("name", name);
        req.put("password", password);
        JSONObject res = request("POST", cleanUrl(baseUrl) + "/api/login", null, req.toString());
        String token = res.optString("token", "");
        if (token.isEmpty()) throw new Exception("登录失败，未返回令牌");
        return token;
    }

    public static JSONObject fetchState(String baseUrl, String token) throws Exception {
        return request("GET", cleanUrl(baseUrl) + "/api", token, null);
    }

    public static JSONObject postAction(String baseUrl, String token, JSONObject payload) throws Exception {
        return request("POST", cleanUrl(baseUrl) + "/api", token, payload.toString());
    }

    private static JSONObject request(String method, String urlStr, String token, String body) throws Exception {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlStr);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod(method);
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(12000);
            conn.setRequestProperty("Accept", "application/json");
            if (token != null && !token.isEmpty()) {
                conn.setRequestProperty("Authorization", "Bearer " + token);
            }
            if (body != null) {
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
                byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(bytes);
                }
            }
            int code = conn.getResponseCode();
            InputStream stream = code >= 200 && code < 400 ? conn.getInputStream() : conn.getErrorStream();
            StringBuilder sb = new StringBuilder();
            if (stream != null) {
                try (BufferedReader br = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = br.readLine()) != null) sb.append(line);
                }
            }
            String raw = sb.toString();
            JSONObject json = raw.isEmpty() ? new JSONObject() : new JSONObject(raw);
            if (code >= 400) {
                String msg = json.optString("error", "请求失败 (" + code + ")");
                throw new Exception(code == 401 ? "未登录或登录已过期：" + msg : msg);
            }
            return json;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }
}
