name: social

on:
  push:
    branches: [main]
    paths: ["social/*.json"]
  schedule:
    - cron: "37 11 * * *"   # 매일 20:37 (한국 시간) 한 편 발행
    - cron: "17 2 * * 1"    # 매주 월요일 11:17 토큰 연장
  workflow_dispatch:
    inputs:
      task:
        description: "image / post / refresh"
        default: "post"

permissions:
  contents: write

concurrency: social

jobs:
  run:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with: { python-version: "3.12" }
      - run: pip install pillow
      - name: pick task
        id: t
        run: |
          if [ "${{ github.event_name }}" = "push" ]; then echo "task=image" >> $GITHUB_OUTPUT
          elif [ "${{ github.event.schedule }}" = "17 2 * * 1" ]; then echo "task=refresh" >> $GITHUB_OUTPUT
          elif [ "${{ github.event_name }}" = "schedule" ]; then echo "task=post" >> $GITHUB_OUTPUT
          else echo "task=${{ github.event.inputs.task }}" >> $GITHUB_OUTPUT; fi
      - name: run
        id: r
        env:
          GEMINI_API_KEY: ${{ secrets.GEMINI_API_KEY }}
          IG_USER_ID: ${{ secrets.IG_USER_ID }}
          IG_ACCESS_TOKEN: ${{ secrets.IG_ACCESS_TOKEN }}
          THREADS_USER_ID: ${{ secrets.THREADS_USER_ID }}
          THREADS_ACCESS_TOKEN: ${{ secrets.THREADS_ACCESS_TOKEN }}
        run: python scripts/social.py ${{ steps.t.outputs.task }}
      - name: save refreshed tokens
        if: steps.t.outputs.task == 'refresh'
        env:
          GH_TOKEN: ${{ secrets.GH_PAT }}
        run: |
          gh secret set IG_ACCESS_TOKEN --body "${{ steps.r.outputs.ig }}"
          gh secret set THREADS_ACCESS_TOKEN --body "${{ steps.r.outputs.th }}"
      - name: commit
        if: steps.t.outputs.task != 'refresh'
        run: |
          git config user.name boogl
          git config user.email boogl@users.noreply.github.com
          git add -A
          git diff --cached --quiet || (git commit -m "social: ${{ steps.t.outputs.task }}" && git push)
