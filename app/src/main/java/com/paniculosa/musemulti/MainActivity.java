package com.paniculosa.musemulti;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Bundle;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

public class MainActivity extends Activity {
    private final int bg = Color.rgb(17, 18, 26);
    private final int panel = Color.rgb(31, 33, 45);
    private final int accent = Color.rgb(190, 174, 255);

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(bg);
        getWindow().setNavigationBarColor(bg);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(20), dp(24), dp(20), dp(20));
        root.setBackgroundColor(bg);

        TextView title = new TextView(this);
        title.setText("AZWA CANVAS");
        title.setTextColor(Color.WHITE);
        title.setTextSize(26);
        title.setTypeface(null, Typeface.BOLD);
        root.addView(title);

        TextView subtitle = new TextView(this);
        subtitle.setText("Mobile · 10 workspace Muse dengan sesi login terpisah. Pilih akun untuk mulai.");
        subtitle.setTextColor(0xFFB9BBC8);
        subtitle.setTextSize(14);
        LinearLayout.LayoutParams sp = new LinearLayout.LayoutParams(-1, -2);
        sp.topMargin = dp(7); sp.bottomMargin = dp(20);
        root.addView(subtitle, sp);

        for (int i = 1; i <= 10; i++) {
            final int number = i;
            Button b = new Button(this);
            b.setAllCaps(false);
            b.setText((i == 1 ? "Panic" : i == 2 ? "Kero" : "Akun " + i) + "     ›");
            b.setTextSize(16);
            b.setTextColor(Color.WHITE);
            b.setGravity(Gravity.CENTER_VERTICAL | Gravity.START);
            b.setBackgroundTintList(android.content.res.ColorStateList.valueOf(panel));
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, dp(54));
            p.bottomMargin = dp(10);
            root.addView(b, p);
            b.setOnClickListener(v -> openAccount(number));
        }
        setContentView(root);
    }

    private void openAccount(int n) {
        Class<?>[] pages = {Account1Activity.class, Account2Activity.class, Account3Activity.class,
                Account4Activity.class, Account5Activity.class, Account6Activity.class,
                Account7Activity.class, Account8Activity.class, Account9Activity.class,
                Account10Activity.class};
        startActivity(new Intent(this, pages[n - 1]));
    }
    private int dp(int v) { return (int)(v * getResources().getDisplayMetrics().density + 0.5f); }
}
