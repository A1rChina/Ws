package com.ways.pda;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.text.InputType;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Spinner;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {
    private static final String PREFS = "ways_pda_prefs";
    private static final String[] SCAN_ACTIONS = {
        "android.intent.ACTION_DECODE_DATA",
        "nlscan.action.SCANNER_RESULT",
        "com.symbol.datawedge.api.RESULT_ACTION",
        "com.android.server.scannerservice.broadcast",
        "scan.rcv.message",
        "com.honeywell.decode.intent.action.EDIT_DATA"
    };
    private static final String[] INBOUND_TYPES = {
        "台账分配上架", "采购入库", "完工入库", "退货入库"
    };
    private static final String[] OUTBOUND_TYPES = {
        "交付拣货", "生产领料", "其他出库"
    };

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private SharedPreferences prefs;
    private String serverUrl = "";
    private String username = "";
    private String token = "";
    private JSONObject state;

    private String selectedLocId = "";
    private String selectedSku = "";
    private boolean kbdEnabled = false;

    private TextView statusText;
    private EditText scanInput;
    private Button kbdBtn;
    private TextView lockCard;
    private TextView pickTitle;
    private LinearLayout pickList;
    private LinearLayout resultList;
    private LinearLayout docList;

    private final BroadcastReceiver scanReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent == null) return;
            String code = extractBarcode(intent);
            if (code != null && !code.trim().isEmpty()) {
                handleScan(code.trim());
            }
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        serverUrl = prefs.getString("serverUrl", "http://192.168.1.100:8787");
        username = prefs.getString("username", "");
        token = prefs.getString("token", "");

        setTitle("Ways 仓储扫码");
        buildUi();

        if (!serverUrl.isEmpty()) {
            refreshState(false);
        } else {
            openSettingsDialog();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        IntentFilter filter = new IntentFilter();
        for (String act : SCAN_ACTIONS) filter.addAction(act);
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(scanReceiver, filter, RECEIVER_EXPORTED);
        } else {
            registerReceiver(scanReceiver, filter);
        }
        focusScan();
    }

    @Override
    protected void onPause() {
        super.onPause();
        try {
            unregisterReceiver(scanReceiver);
        } catch (Exception ignored) {}
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        executor.shutdownNow();
    }

    private void buildUi() {
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(Color.parseColor("#F4F6F9"));

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        int pad = dp(14);
        root.setPadding(pad, pad, pad, dp(28));
        scroll.addView(root);

        // Top connection bar
        LinearLayout topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        statusText = new TextView(this);
        statusText.setText("未连接服务器");
        statusText.setTextSize(13);
        statusText.setTextColor(Color.parseColor("#334155"));
        LinearLayout.LayoutParams stLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        topBar.addView(statusText, stLp);

        Button syncBtn = makeBtn("同步", "#E2E8F0", "#0F172A", v -> refreshState(true));
        Button cfgBtn = makeBtn("连接设置", "#E2E8F0", "#0F172A", v -> openSettingsDialog());
        topBar.addView(syncBtn);
        topBar.addView(space(6));
        topBar.addView(cfgBtn);
        root.addView(topBar);
        root.addView(space(10));

        // Scan box card
        LinearLayout scanCard = makeCard();
        TextView scanTitle = new TextView(this);
        scanTitle.setText("扫码框（按 PDA 侧边扫码键直扫，不弹软键盘）");
        scanTitle.setTextSize(13);
        scanTitle.setTextColor(Color.parseColor("#475569"));
        scanCard.addView(scanTitle);
        scanCard.addView(space(6));

        LinearLayout scanRow = new LinearLayout(this);
        scanRow.setOrientation(LinearLayout.HORIZONTAL);
        scanInput = new EditText(this);
        scanInput.setHint("扫入库位码（如 A-01-01）或物料码（AF-3101）");
        scanInput.setSingleLine(true);
        scanInput.setTextSize(16);
        scanInput.setImeOptions(EditorInfo.IME_ACTION_SEARCH);
        scanInput.setShowSoftInputOnFocus(false);
        scanInput.setOnEditorActionListener((v, actionId, event) -> {
            handleScan(scanInput.getText().toString().trim());
            return true;
        });
        scanInput.setOnKeyListener((v, keyCode, event) -> {
            if (event.getAction() == KeyEvent.ACTION_DOWN &&
                (keyCode == KeyEvent.KEYCODE_ENTER || keyCode == KeyEvent.KEYCODE_TAB)) {
                handleScan(scanInput.getText().toString().trim());
                return true;
            }
            return false;
        });
        LinearLayout.LayoutParams inLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        scanRow.addView(scanInput, inLp);

        kbdBtn = makeBtn("键盘", "#E2E8F0", "#0F172A", v -> toggleKeyboard());
        scanRow.addView(space(6));
        scanRow.addView(kbdBtn);
        scanCard.addView(scanRow);
        root.addView(scanCard);
        root.addView(space(10));

        // Current lock card + big action buttons
        LinearLayout actionCard = makeCard();
        lockCard = new TextView(this);
        lockCard.setText("当前未锁定库位/物料，请先扫码");
        lockCard.setTextSize(14);
        lockCard.setTextColor(Color.parseColor("#0F172A"));
        actionCard.addView(lockCard);
        actionCard.addView(space(10));

        LinearLayout btnRow = new LinearLayout(this);
        btnRow.setOrientation(LinearLayout.HORIZONTAL);
        Button outBtn = makeBtn("扫码出库", "#0F4C81", "#FFFFFF", v -> openOutboundDialog());
        Button inBtn = makeBtn("入库上架", "#0F766E", "#FFFFFF", v -> openInboundDialog());
        Button moveBtn = makeBtn("移库", "#475569", "#FFFFFF", v -> openMoveDialog());
        LinearLayout.LayoutParams bLp = new LinearLayout.LayoutParams(0, dp(46), 1f);
        btnRow.addView(outBtn, bLp);
        btnRow.addView(space(8));
        btnRow.addView(inBtn, bLp);
        btnRow.addView(space(8));
        btnRow.addView(moveBtn, bLp);
        actionCard.addView(btnRow);

        Button clearBtn = makeBtn("清除锁定", "#F1F5F9", "#475569", v -> {
            selectedLocId = "";
            selectedSku = "";
            scanInput.setText("");
            renderSelection();
            focusScan();
        });
        LinearLayout.LayoutParams clLp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(38));
        clLp.topMargin = dp(8);
        actionCard.addView(clearBtn, clLp);

        root.addView(actionCard);
        root.addView(space(12));

        // Pending picking tasks section
        pickTitle = new TextView(this);
        pickTitle.setText("待拣备料任务（0）");
        pickTitle.setTypeface(null, Typeface.BOLD);
        pickTitle.setTextColor(Color.parseColor("#B45309"));
        root.addView(pickTitle);
        root.addView(space(6));

        pickList = new LinearLayout(this);
        pickList.setOrientation(LinearLayout.VERTICAL);
        root.addView(pickList);
        root.addView(space(12));

        // Matched bins / items section
        TextView resTitle = new TextView(this);
        resTitle.setText("库位 / 物料明细（点击可快速选中）");
        resTitle.setTypeface(null, Typeface.BOLD);
        resTitle.setTextColor(Color.parseColor("#1E293B"));
        root.addView(resTitle);
        root.addView(space(6));

        resultList = new LinearLayout(this);
        resultList.setOrientation(LinearLayout.VERTICAL);
        root.addView(resultList);
        root.addView(space(12));

        // Recent warehouse docs
        TextView docTitle = new TextView(this);
        docTitle.setText("最近仓储流水");
        docTitle.setTypeface(null, Typeface.BOLD);
        docTitle.setTextColor(Color.parseColor("#1E293B"));
        root.addView(docTitle);
        root.addView(space(6));

        docList = new LinearLayout(this);
        docList.setOrientation(LinearLayout.VERTICAL);
        root.addView(docList);

        setContentView(scroll);
    }

    private void toggleKeyboard() {
        kbdEnabled = !kbdEnabled;
        scanInput.setShowSoftInputOnFocus(kbdEnabled);
        kbdBtn.setText(kbdEnabled ? "防弹" : "键盘");
        scanInput.requestFocus();
        InputMethodManager imm = (InputMethodManager) getSystemService(INPUT_METHOD_SERVICE);
        if (imm != null) {
            if (kbdEnabled) imm.showSoftInput(scanInput, InputMethodManager.SHOW_IMPLICIT);
            else imm.hideSoftInputFromWindow(scanInput.getWindowToken(), 0);
        }
    }

    private void focusScan() {
        mainHandler.postDelayed(() -> {
            if (scanInput != null) {
                scanInput.requestFocus();
                scanInput.selectAll();
            }
        }, 80);
    }

    private void vibrateScan() {
        try {
            Vibrator vib = (Vibrator) getSystemService(VIBRATOR_SERVICE);
            if (vib != null && vib.hasVibrator()) {
                if (Build.VERSION.SDK_INT >= 26) {
                    vib.vibrate(VibrationEffect.createOneShot(55, VibrationEffect.DEFAULT_AMPLITUDE));
                } else {
                    vib.vibrate(55);
                }
            }
        } catch (Exception ignored) {}
    }

    private String extractBarcode(Intent intent) {
        String[] keys = {"barcode_string", "SCAN_BARCODE1", "com.symbol.datawedge.data_string", "scannerdata", "barocode", "barcode", "data"};
        for (String k : keys) {
            String v = intent.getStringExtra(k);
            if (v != null && !v.trim().isEmpty()) return v;
        }
        return null;
    }

    private void handleScan(String code) {
        if (code.isEmpty()) return;
        scanInput.setText(code);
        scanInput.selectAll();
        if (state == null) {
            toast("请先连接并同步服务器");
            return;
        }
        vibrateScan();
        String upper = code.toUpperCase(Locale.ROOT);
        JSONArray locs = state.optJSONArray("whLocations");
        if (locs != null) {
            for (int i = 0; i < locs.length(); i++) {
                JSONObject l = locs.optJSONObject(i);
                if (l == null) continue;
                if (l.optString("id").toUpperCase(Locale.ROOT).equals(upper) ||
                    l.optString("code").toUpperCase(Locale.ROOT).equals(upper)) {
                    selectedLocId = l.optString("id");
                    renderSelection();
                    toast("已锁定库位 " + l.optString("code"));
                    focusScan();
                    return;
                }
            }
        }
        JSONArray items = state.optJSONArray("items");
        if (items != null) {
            for (int i = 0; i < items.length(); i++) {
                JSONObject it = items.optJSONObject(i);
                if (it != null && it.optString("sku").toUpperCase(Locale.ROOT).equals(upper)) {
                    selectedSku = it.optString("sku");
                    renderSelection();
                    toast("已识别物料 " + selectedSku);
                    focusScan();
                    return;
                }
            }
        }
        toast("未匹配到库位或物料：" + code);
        focusScan();
    }

    private void refreshState(boolean showToast) {
        statusText.setText("同步中…");
        executor.execute(() -> {
            try {
                JSONObject next = ApiClient.fetchState(serverUrl, token);
                mainHandler.post(() -> {
                    state = next;
                    JSONObject u = state.optJSONObject("user");
                    String uName = u != null ? u.optString("name", "已连接") : "已连接";
                    String uRole = u != null ? u.optString("role", "") : "";
                    boolean demo = state.optBoolean("demo", false);
                    statusText.setText((demo ? "[演示] " : "") + uName + (uRole.isEmpty() ? "" : " · " + uRole) + " · v" + state.optInt("version"));
                    renderSelection();
                    renderDocs();
                    if (showToast) toast("已同步最新库存");
                    focusScan();
                });
            } catch (Exception e) {
                mainHandler.post(() -> {
                    statusText.setText("连接失败");
                    toast(e.getMessage());
                });
            }
        });
    }

    private void submitAction(JSONObject payload, String successMsg) {
        if (state == null) return;
        executor.execute(() -> {
            try {
                payload.put("version", state.optInt("version"));
                JSONObject next = ApiClient.postAction(serverUrl, token, payload);
                mainHandler.post(() -> {
                    state = next;
                    JSONObject u = state.optJSONObject("user");
                    String uName = u != null ? u.optString("name", "已连接") : "已连接";
                    statusText.setText(uName + " · v" + state.optInt("version"));
                    renderSelection();
                    renderDocs();
                    toast(successMsg);
                    focusScan();
                });
            } catch (Exception e) {
                mainHandler.post(() -> {
                    toast(e.getMessage());
                    if (e.getMessage() != null && e.getMessage().contains("刷新")) {
                        refreshState(false);
                    }
                });
            }
        });
    }

    private void renderSelection() {
        renderPicks();
        resultList.removeAllViews();
        if (state == null) return;

        JSONObject loc = findLoc(selectedLocId);
        JSONObject item = loc != null ? findItem(loc.optString("site"), selectedSku) : findItemAny(selectedSku);
        int binQty = (loc != null && !selectedSku.isEmpty()) ? getBinQty(loc.optString("id"), selectedSku) : 0;

        StringBuilder sb = new StringBuilder();
        sb.append("锁定库位：").append(loc != null ? loc.optString("site") + " · " + loc.optString("code") + "（" + loc.optString("zone") + "）" : "未锁定");
        sb.append("\n锁定物料：").append(!selectedSku.isEmpty() ? selectedSku + (item != null ? " · " + item.optString("name") : "") : "未锁定");
        if (loc != null && !selectedSku.isEmpty()) {
            sb.append("\n该库位可用数量：").append(binQty).append("   |   仓库总台账：").append(item != null ? item.optInt("stock") : 0);
        }
        lockCard.setText(sb.toString());

        JSONArray stocks = state.optJSONArray("whStocks");
        if (stocks == null) return;

        int shown = 0;
        for (int i = 0; i < stocks.length(); i++) {
            JSONObject w = stocks.optJSONObject(i);
            if (w == null || w.optInt("qty") <= 0) continue;
            if (!selectedLocId.isEmpty() && !w.optString("locId").equals(selectedLocId)) continue;
            if (!selectedSku.isEmpty() && !w.optString("sku").equalsIgnoreCase(selectedSku)) continue;

            JSONObject rowLoc = findLoc(w.optString("locId"));
            String locCode = rowLoc != null ? rowLoc.optString("code") : w.optString("locId");
            String sku = w.optString("sku");
            JSONObject rowItem = findItem(w.optString("site"), sku);
            String name = rowItem != null ? rowItem.optString("name") : "";

            LinearLayout row = makeCard();
            TextView tv = new TextView(this);
            tv.setText(w.optString("site") + " · " + locCode + "   |   " + sku + " " + name + "\n库位数量：" + w.optInt("qty") + (w.optString("batchNo").isEmpty() ? "" : "   批次：" + w.optString("batchNo")));
            tv.setTextSize(14);
            tv.setTextColor(Color.parseColor("#0F172A"));
            row.addView(tv);
            row.setOnClickListener(v -> {
                selectedLocId = w.optString("locId");
                selectedSku = sku;
                renderSelection();
            });
            resultList.addView(row);
            resultList.addView(space(6));
            shown++;
            if (shown >= 25) break;
        }
        if (shown == 0) {
            TextView empty = new TextView(this);
            empty.setText("暂无匹配的库位库存，可直接点击「入库上架」");
            empty.setTextColor(Color.parseColor("#64748B"));
            resultList.addView(empty);
        }
    }

    private void renderPicks() {
        pickList.removeAllViews();
        if (state == null) return;
        JSONArray tasks = state.optJSONArray("whPickTasks");
        int pendingCount = 0;
        if (tasks != null) {
            for (int i = 0; i < tasks.length(); i++) {
                JSONObject task = tasks.optJSONObject(i);
                if (task == null) continue;
                String st = task.optString("status");
                if ("已完成".equals(st) || "已取消".equals(st)) continue;
                JSONArray lines = task.optJSONArray("items");
                if (lines == null) continue;
                for (int j = 0; j < lines.length(); j++) {
                    JSONObject line = lines.optJSONObject(j);
                    if (line == null || line.optBoolean("done", false)) continue;
                    String sku = line.optString("sku");
                    if (!selectedSku.isEmpty() && !sku.equalsIgnoreCase(selectedSku)) continue;

                    pendingCount++;
                    int rem = line.optInt("needQty") - line.optInt("pickedQty");
                    LinearLayout card = makeCard();
                    TextView tv = new TextView(this);
                    tv.setText(task.optString("id") + " · " + task.optString("title")
                        + "\n" + task.optString("site") + " · 推荐库位 " + line.optString("locCode", "待指定")
                        + "\n物料：" + sku + " " + line.optString("name") + "   |   待拣：" + rem);
                    tv.setTextSize(14);
                    tv.setTextColor(Color.parseColor("#0F172A"));
                    card.addView(tv);
                    card.addView(space(6));

                    Button pickBtn = makeBtn("完成此项拣料（消单）", "#D97706", "#FFFFFF", v -> openPickConfirmDialog(task, line));
                    card.addView(pickBtn);
                    pickList.addView(card);
                    pickList.addView(space(8));
                }
            }
        }
        pickTitle.setText("待拣备料任务（" + pendingCount + "）");
        if (pendingCount == 0) {
            TextView empty = new TextView(this);
            empty.setText(selectedSku.isEmpty() ? "当前无待拣备料任务" : "当前物料无待拣任务（清除锁定可看全部）");
            empty.setTextColor(Color.parseColor("#64748B"));
            pickList.addView(empty);
        }
    }

    private void openPickConfirmDialog(JSONObject task, JSONObject line) {
        String site = task.optString("site");
        String sku = line.optString("sku");
        int rem = line.optInt("needQty") - line.optInt("pickedQty");

        List<JSONObject> siteLocs = new ArrayList<>();
        List<String> labels = new ArrayList<>();
        int selIdx = 0;
        String preferLocId = !selectedLocId.isEmpty() ? selectedLocId : line.optString("locId");
        for (JSONObject l : activeLocs()) {
            if (!l.optString("site").equals(site)) continue;
            int binQty = getBinQty(l.optString("id"), sku);
            siteLocs.add(l);
            labels.add(l.optString("code") + "（" + l.optString("zone") + " · 可用 " + binQty + "）");
            if (l.optString("id").equals(preferLocId)) selIdx = siteLocs.size() - 1;
        }
        if (siteLocs.isEmpty()) {
            toast("仓库 " + site + " 暂无可用库位");
            return;
        }

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        int p = dp(16);
        box.setPadding(p, p, p, dp(6));

        Spinner locSp = makeSpinner(labels.toArray(new String[0]));
        locSp.setSelection(selIdx);

        EditText qtyIn = new EditText(this);
        qtyIn.setInputType(InputType.TYPE_CLASS_NUMBER);
        qtyIn.setText(String.valueOf(rem));

        box.addView(label("取货库位（" + site + "）", locSp));
        box.addView(label("本次拣料数量（待拣 " + rem + "）", qtyIn));
        box.addView(quickQtyBar(qtyIn));

        new AlertDialog.Builder(this)
            .setTitle("拣料消单 · " + sku)
            .setView(box)
            .setPositiveButton("确认拣料并消单", (d, w) -> {
                try {
                    JSONObject loc = siteLocs.get(locSp.getSelectedItemPosition());
                    JSONObject payload = new JSONObject();
                    payload.put("type", "whPickDo");
                    payload.put("taskId", task.optString("id"));
                    payload.put("lineId", line.optString("lineId"));
                    payload.put("locId", loc.optString("id"));
                    payload.put("qty", Integer.parseInt(qtyIn.getText().toString().trim()));
                    submitAction(payload, "拣料完成，任务已消除");
                } catch (Exception e) {
                    toast("输入有误：" + e.getMessage());
                }
            })
            .setNegativeButton("取消", null)
            .show();
    }

    private void renderDocs() {
        docList.removeAllViews();
        if (state == null) return;
        JSONArray docs = state.optJSONArray("whDocs");
        if (docs == null || docs.length() == 0) return;
        int limit = Math.min(6, docs.length());
        for (int i = 0; i < limit; i++) {
            JSONObject d = docs.optJSONObject(i);
            if (d == null) continue;
            LinearLayout card = makeCard();
            TextView tv = new TextView(this);
            tv.setText(d.optString("id") + " · " + d.optString("direction") + "（" + d.optString("bizType") + "）\n"
                + d.optString("site") + " · " + d.optString("sku") + " × " + d.optInt("qty") + " · " + d.optString("ref"));
            tv.setTextSize(13);
            tv.setTextColor(Color.parseColor("#334155"));
            card.addView(tv);
            docList.addView(card);
            docList.addView(space(6));
        }
    }

    private void openSettingsDialog() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        int p = dp(18);
        box.setPadding(p, p, p, dp(8));

        EditText urlIn = new EditText(this);
        urlIn.setHint("服务器地址（如 https://ws.xxx.workers.dev）");
        urlIn.setText(serverUrl);
        urlIn.setSingleLine(true);

        EditText userIn = new EditText(this);
        userIn.setHint("用户名（演示模式可留空）");
        userIn.setText(username);
        userIn.setSingleLine(true);

        EditText passIn = new EditText(this);
        passIn.setHint("密码（演示模式可留空）");
        passIn.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        passIn.setSingleLine(true);

        box.addView(label("服务器地址", urlIn));
        box.addView(space(8));
        box.addView(label("登录账号（正式环境必填）", userIn));
        box.addView(space(8));
        box.addView(label("登录密码", passIn));

        new AlertDialog.Builder(this)
            .setTitle("连接 Ways 服务器")
            .setView(box)
            .setPositiveButton("连接并同步", (d, w) -> {
                serverUrl = urlIn.getText().toString().trim();
                username = userIn.getText().toString().trim();
                String pwd = passIn.getText().toString();
                prefs.edit().putString("serverUrl", serverUrl).putString("username", username).apply();
                if (!username.isEmpty() && !pwd.isEmpty()) {
                    executor.execute(() -> {
                        try {
                            String tk = ApiClient.login(serverUrl, username, pwd);
                            token = tk;
                            prefs.edit().putString("token", token).apply();
                            mainHandler.post(() -> refreshState(true));
                        } catch (Exception e) {
                            mainHandler.post(() -> toast(e.getMessage()));
                        }
                    });
                } else {
                    token = "";
                    prefs.edit().remove("token").apply();
                    refreshState(true);
                }
            })
            .setNegativeButton("取消", null)
            .show();
    }

    private void openOutboundDialog() {
        if (state == null) { toast("请先同步服务器"); return; }
        List<JSONObject> locs = activeLocsWithStock();
        if (locs.isEmpty()) { toast("库位暂无可出库库存"); return; }

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        int p = dp(16);
        box.setPadding(p, p, p, dp(6));

        Spinner typeSp = makeSpinner(OUTBOUND_TYPES);
        List<String> locLabels = new ArrayList<>();
        int locIdx = 0;
        for (int i = 0; i < locs.size(); i++) {
            JSONObject l = locs.get(i);
            locLabels.add(l.optString("site") + " · " + l.optString("code") + "（" + l.optString("zone") + "）");
            if (l.optString("id").equals(selectedLocId)) locIdx = i;
        }
        Spinner locSp = makeSpinner(locLabels.toArray(new String[0]));
        locSp.setSelection(locIdx);

        EditText skuIn = new EditText(this);
        skuIn.setText(selectedSku);
        skuIn.setHint("物料编码（如 AF-3101）");

        EditText qtyIn = new EditText(this);
        qtyIn.setInputType(InputType.TYPE_CLASS_NUMBER);
        qtyIn.setText("1");

        EditText refIn = new EditText(this);
        refIn.setText("PDA扫码出库");

        box.addView(label("出库类型", typeSp));
        box.addView(label("拣货库位", locSp));
        box.addView(label("物料编码", skuIn));
        box.addView(label("出库数量", qtyIn));
        box.addView(quickQtyBar(qtyIn));
        box.addView(label("单号/备注", refIn));

        new AlertDialog.Builder(this)
            .setTitle("扫码出库")
            .setView(box)
            .setPositiveButton("确认出库", (d, w) -> {
                try {
                    JSONObject loc = locs.get(locSp.getSelectedItemPosition());
                    JSONObject payload = new JSONObject();
                    payload.put("type", "whOutbound");
                    payload.put("bizType", OUTBOUND_TYPES[typeSp.getSelectedItemPosition()]);
                    payload.put("locId", loc.optString("id"));
                    payload.put("sku", skuIn.getText().toString().trim());
                    payload.put("qty", Integer.parseInt(qtyIn.getText().toString().trim()));
                    payload.put("ref", refIn.getText().toString().trim());
                    submitAction(payload, "出库成功");
                } catch (Exception e) {
                    toast("输入有误：" + e.getMessage());
                }
            })
            .setNegativeButton("取消", null)
            .show();
    }

    private void openInboundDialog() {
        if (state == null) { toast("请先同步服务器"); return; }
        List<JSONObject> locs = activeLocs();
        if (locs.isEmpty()) { toast("暂无启用库位"); return; }

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        int p = dp(16);
        box.setPadding(p, p, p, dp(6));

        Spinner typeSp = makeSpinner(INBOUND_TYPES);
        List<String> locLabels = new ArrayList<>();
        int locIdx = 0;
        for (int i = 0; i < locs.size(); i++) {
            JSONObject l = locs.get(i);
            locLabels.add(l.optString("site") + " · " + l.optString("code") + "（" + l.optString("zone") + "）");
            if (l.optString("id").equals(selectedLocId)) locIdx = i;
        }
        Spinner locSp = makeSpinner(locLabels.toArray(new String[0]));
        locSp.setSelection(locIdx);

        EditText skuIn = new EditText(this);
        skuIn.setText(selectedSku);
        skuIn.setHint("物料编码（如 AF-3101）");

        EditText qtyIn = new EditText(this);
        qtyIn.setInputType(InputType.TYPE_CLASS_NUMBER);
        qtyIn.setText("1");

        EditText batchIn = new EditText(this);
        batchIn.setHint("批次号（可选）");

        EditText refIn = new EditText(this);
        refIn.setText("PDA扫码入库");

        box.addView(label("入库类型", typeSp));
        box.addView(label("目标库位", locSp));
        box.addView(label("物料编码", skuIn));
        box.addView(label("入库数量", qtyIn));
        box.addView(quickQtyBar(qtyIn));
        box.addView(label("批次号", batchIn));
        box.addView(label("单号/备注", refIn));

        new AlertDialog.Builder(this)
            .setTitle("扫码入库上架")
            .setView(box)
            .setPositiveButton("确认入库", (d, w) -> {
                try {
                    JSONObject loc = locs.get(locSp.getSelectedItemPosition());
                    JSONObject payload = new JSONObject();
                    payload.put("type", "whInbound");
                    payload.put("bizType", INBOUND_TYPES[typeSp.getSelectedItemPosition()]);
                    payload.put("locId", loc.optString("id"));
                    payload.put("sku", skuIn.getText().toString().trim());
                    payload.put("qty", Integer.parseInt(qtyIn.getText().toString().trim()));
                    payload.put("batchNo", batchIn.getText().toString().trim());
                    payload.put("ref", refIn.getText().toString().trim());
                    submitAction(payload, "入库成功");
                } catch (Exception e) {
                    toast("输入有误：" + e.getMessage());
                }
            })
            .setNegativeButton("取消", null)
            .show();
    }

    private void openMoveDialog() {
        if (state == null) { toast("请先同步服务器"); return; }
        List<JSONObject> fromLocs = activeLocsWithStock();
        List<JSONObject> allLocs = activeLocs();
        if (fromLocs.isEmpty() || allLocs.size() < 2) { toast("需要至少两个库位且有可移动库存"); return; }

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        int p = dp(16);
        box.setPadding(p, p, p, dp(6));

        List<String> fromLabels = new ArrayList<>();
        int fromIdx = 0;
        for (int i = 0; i < fromLocs.size(); i++) {
            JSONObject l = fromLocs.get(i);
            fromLabels.add(l.optString("site") + " · " + l.optString("code"));
            if (l.optString("id").equals(selectedLocId)) fromIdx = i;
        }
        List<String> toLabels = new ArrayList<>();
        for (JSONObject l : allLocs) toLabels.add(l.optString("site") + " · " + l.optString("code"));

        Spinner fromSp = makeSpinner(fromLabels.toArray(new String[0]));
        fromSp.setSelection(fromIdx);
        Spinner toSp = makeSpinner(toLabels.toArray(new String[0]));

        EditText skuIn = new EditText(this);
        skuIn.setText(selectedSku);
        skuIn.setHint("物料编码");

        EditText qtyIn = new EditText(this);
        qtyIn.setInputType(InputType.TYPE_CLASS_NUMBER);
        qtyIn.setText("1");

        box.addView(label("源库位", fromSp));
        box.addView(label("目标库位", toSp));
        box.addView(label("物料编码", skuIn));
        box.addView(label("移动数量", qtyIn));
        box.addView(quickQtyBar(qtyIn));

        new AlertDialog.Builder(this)
            .setTitle("库位移动")
            .setView(box)
            .setPositiveButton("确认移库", (d, w) -> {
                try {
                    JSONObject from = fromLocs.get(fromSp.getSelectedItemPosition());
                    JSONObject to = allLocs.get(toSp.getSelectedItemPosition());
                    JSONObject payload = new JSONObject();
                    payload.put("type", "whMove");
                    payload.put("locId", from.optString("id"));
                    payload.put("toLocId", to.optString("id"));
                    payload.put("sku", skuIn.getText().toString().trim());
                    payload.put("qty", Integer.parseInt(qtyIn.getText().toString().trim()));
                    payload.put("ref", "PDA移库");
                    submitAction(payload, "移库成功");
                } catch (Exception e) {
                    toast("输入有误：" + e.getMessage());
                }
            })
            .setNegativeButton("取消", null)
            .show();
    }

    private List<JSONObject> activeLocs() {
        List<JSONObject> list = new ArrayList<>();
        JSONArray arr = state.optJSONArray("whLocations");
        if (arr == null) return list;
        for (int i = 0; i < arr.length(); i++) {
            JSONObject l = arr.optJSONObject(i);
            if (l != null && l.optBoolean("active", true)) list.add(l);
        }
        return list;
    }

    private List<JSONObject> activeLocsWithStock() {
        List<JSONObject> list = new ArrayList<>();
        JSONArray stocks = state.optJSONArray("whStocks");
        for (JSONObject l : activeLocs()) {
            if (stocks == null) continue;
            for (int j = 0; j < stocks.length(); j++) {
                JSONObject w = stocks.optJSONObject(j);
                if (w != null && w.optString("locId").equals(l.optString("id")) && w.optInt("qty") > 0) {
                    list.add(l);
                    break;
                }
            }
        }
        return list;
    }

    private JSONObject findLoc(String locId) {
        if (state == null || locId == null || locId.isEmpty()) return null;
        JSONArray arr = state.optJSONArray("whLocations");
        if (arr == null) return null;
        for (int i = 0; i < arr.length(); i++) {
            JSONObject l = arr.optJSONObject(i);
            if (l != null && l.optString("id").equals(locId)) return l;
        }
        return null;
    }

    private JSONObject findItem(String site, String sku) {
        if (state == null || sku == null || sku.isEmpty()) return null;
        JSONArray arr = state.optJSONArray("items");
        if (arr == null) return null;
        for (int i = 0; i < arr.length(); i++) {
            JSONObject it = arr.optJSONObject(i);
            if (it != null && it.optString("site").equals(site) && it.optString("sku").equalsIgnoreCase(sku)) return it;
        }
        return null;
    }

    private JSONObject findItemAny(String sku) {
        if (state == null || sku == null || sku.isEmpty()) return null;
        JSONArray arr = state.optJSONArray("items");
        if (arr == null) return null;
        for (int i = 0; i < arr.length(); i++) {
            JSONObject it = arr.optJSONObject(i);
            if (it != null && it.optString("sku").equalsIgnoreCase(sku)) return it;
        }
        return null;
    }

    private int getBinQty(String locId, String sku) {
        if (state == null) return 0;
        JSONArray arr = state.optJSONArray("whStocks");
        if (arr == null) return 0;
        int sum = 0;
        for (int i = 0; i < arr.length(); i++) {
            JSONObject w = arr.optJSONObject(i);
            if (w != null && w.optString("locId").equals(locId) && w.optString("sku").equalsIgnoreCase(sku)) {
                sum += w.optInt("qty");
            }
        }
        return sum;
    }

    private LinearLayout quickQtyBar(EditText qtyIn) {
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        for (int delta : new int[]{1, 10, 50, 100}) {
            Button b = makeBtn("+" + delta, "#E2E8F0", "#0F172A", v -> {
                int cur = 0;
                try { cur = Integer.parseInt(qtyIn.getText().toString().trim()); } catch (Exception ignored) {}
                qtyIn.setText(String.valueOf(cur + delta));
            });
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, dp(36), 1f);
            lp.rightMargin = dp(4);
            row.addView(b, lp);
        }
        return row;
    }

    private Spinner makeSpinner(String[] items) {
        Spinner sp = new Spinner(this);
        ArrayAdapter<String> ad = new ArrayAdapter<>(this, android.R.layout.simple_spinner_dropdown_item, items);
        sp.setAdapter(ad);
        return sp;
    }

    private LinearLayout label(String title, View field) {
        LinearLayout wrap = new LinearLayout(this);
        wrap.setOrientation(LinearLayout.VERTICAL);
        TextView tv = new TextView(this);
        tv.setText(title);
        tv.setTextSize(12);
        tv.setTextColor(Color.parseColor("#475569"));
        wrap.addView(tv);
        wrap.addView(field);
        return wrap;
    }

    private LinearLayout makeCard() {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setBackgroundColor(Color.WHITE);
        int p = dp(12);
        card.setPadding(p, p, p, p);
        card.setElevation(dp(1));
        return card;
    }

    private Button makeBtn(String text, String bg, String fg, View.OnClickListener onClick) {
        Button b = new Button(this);
        b.setText(text);
        b.setBackgroundColor(Color.parseColor(bg));
        b.setTextColor(Color.parseColor(fg));
        b.setAllCaps(false);
        b.setTextSize(14);
        b.setOnClickListener(onClick);
        return b;
    }

    private View space(int dpVal) {
        View v = new View(this);
        v.setLayoutParams(new LinearLayout.LayoutParams(dp(dpVal), dp(dpVal)));
        return v;
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    private void toast(String msg) {
        Toast.makeText(this, msg, Toast.LENGTH_SHORT).show();
    }
}
