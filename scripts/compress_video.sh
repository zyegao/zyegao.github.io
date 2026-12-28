#!/usr/bin/env bash
# 将机器人真机/仿真原始录屏压制为网页轻量 MP4（支持渐进式快速加载）
# 用法: ./scripts/compress_video.sh input.mp4 output_name
# 输出: videos/<output_name>_720p.mp4 (详情页) 与 videos/<output_name>_480p.mp4 (预览)

set -euo pipefail

if [ "$#" -lt 2 ]; then
  echo "用法: $0 <输入视频路径> <输出文件名前缀>"
  echo "示例: $0 ~/raw_videos/vla_plug_real.mp4 manip-vla-plug-real"
  exit 1
fi

INPUT="$1"
NAME="$2"
mkdir -p videos

echo "[1/2] 压制 720p 详情版 -> videos/${NAME}_720p.mp4"
ffmpeg -y -i "$INPUT"   -vf "scale=-2:720:flags=lanczos"   -c:v libx264 -preset slow -crf 24 -pix_fmt yuv420p   -an -movflags +faststart   "videos/${NAME}_720p.mp4"

echo "[2/2] 压制 480p 轻量预览版 -> videos/${NAME}_480p.mp4"
ffmpeg -y -i "$INPUT"   -vf "scale=-2:480:flags=lanczos,fps=24"   -c:v libx264 -preset slow -crf 27 -pix_fmt yuv420p   -an -movflags +faststart   "videos/${NAME}_480p.mp4"

ls -lh "videos/${NAME}_720p.mp4" "videos/${NAME}_480p.mp4"
echo "完成！可将外链或相对路径填入 data/experiments.json 的 previewVideo / viewVideos 字段。"
