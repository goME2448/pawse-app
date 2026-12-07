/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file QRScannerView.swift
 * @description QR code scanner view using AVFoundation camera integration.
 *              Includes QRCodeScannerSheet and QRScannerViewController.
 * @module Features/Setup/View
 */

import SwiftUI
import AVFoundation

// MARK: - QRScannerView

/// Full-screen QR code scanner using AVFoundation camera.
///
/// Presents camera viewfinder with scanning guide. Contains QRCodeScannerSheet
/// for the actual camera integration and QRScannerViewController for AVFoundation.
struct QRScannerView: View {
    @ObservedObject var viewModel: SetupViewModel
    /// Controls QR scanner sheet presentation
    @State private var isShowingScanner = false
    /// Error message from scanning failures
    @State private var errorMessage: String?

    var body: some View {
        VStack(spacing: 30) {
            Spacer()

            Image(systemName: "qrcode.viewfinder")
                .font(.system(size: 80, weight: .light))
                .foregroundColor(.white.opacity(0.9))

            Text("Scan QR Code")
                .font(.system(size: 40, weight: .medium, design: .rounded))
                .foregroundColor(.white)
                .multilineTextAlignment(.center)

            if let error = errorMessage {
                Text(error)
                    .font(.system(size: 18, weight: .medium, design: .rounded))
                    .foregroundStyle(.red)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal)
            } else {
                Text("Scan the QR code from your teacher to automatically fill in your information.")
                    .font(.system(size: 20, weight: .medium, design: .rounded))
                    .foregroundStyle(.cyan.opacity(0.8))
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.horizontal, 30)
            }

            Spacer()

            Button {
                isShowingScanner = true
            } label: {
                Text("Open Camera")
            }
            .buttonStyle(.borderedProminent)
            .font(.headline.bold())
            .controlSize(.large)
            .tint(.green)

            Spacer().frame(height: 100)
        }
        .padding(.horizontal, 30)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .websiteGradientBackground()
        .sheet(isPresented: $isShowingScanner) {
            QRCodeScannerSheet(onScan: handleQRScan, onCancel: {
                isShowingScanner = false
            })
        }
    }

    private func handleQRScan(_ code: String) {
        isShowingScanner = false

        print("QRScannerView: Scanned code: \(code)")

        // Try to parse as universal link URL first
        if let url = URL(string: code), let qrData = QROnboardingData.extractFromURL(url) {
            print("QRScannerView: Successfully parsed as universal link")
            viewModel.processScannedQR(qrData)
        }
        // Try direct base64 decode
        else if let qrData = QROnboardingData.decode(from: code) {
            print("QRScannerView: Successfully parsed as direct base64")
            viewModel.processScannedQR(qrData)
        }
        // Invalid QR code
        else {
            print("QRScannerView: Failed to parse QR code")
            errorMessage = "Invalid QR code. Please scan the code from your teacher."
        }
    }
}

// MARK: - QR Code Scanner Sheet (AVFoundation)
struct QRCodeScannerSheet: UIViewControllerRepresentable {
    let onScan: (String) -> Void
    let onCancel: () -> Void

    func makeUIViewController(context: Context) -> QRScannerViewController {
        let controller = QRScannerViewController()
        controller.onScan = onScan
        controller.onCancel = onCancel
        return controller
    }

    func updateUIViewController(_ uiViewController: QRScannerViewController, context: Context) {}
}

class QRScannerViewController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
    var captureSession: AVCaptureSession?
    var previewLayer: AVCaptureVideoPreviewLayer?
    var onScan: ((String) -> Void)?
    var onCancel: (() -> Void)?

    private var scanningFrameLayer: CAShapeLayer?
    private var successOverlay: UIView?

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        setupCamera()
        setupUI()
        setupScanningFrame()
    }

    private func setupCamera() {
        captureSession = AVCaptureSession()

        guard let videoCaptureDevice = AVCaptureDevice.default(for: .video) else {
            showError("Camera not available")
            return
        }

        let videoInput: AVCaptureDeviceInput

        do {
            videoInput = try AVCaptureDeviceInput(device: videoCaptureDevice)
        } catch {
            showError("Camera access denied")
            return
        }

        if captureSession?.canAddInput(videoInput) == true {
            captureSession?.addInput(videoInput)
        } else {
            showError("Could not add video input")
            return
        }

        let metadataOutput = AVCaptureMetadataOutput()

        if captureSession?.canAddOutput(metadataOutput) == true {
            captureSession?.addOutput(metadataOutput)

            metadataOutput.setMetadataObjectsDelegate(self, queue: DispatchQueue.main)
            metadataOutput.metadataObjectTypes = [.qr]
        } else {
            showError("Could not add metadata output")
            return
        }

        previewLayer = AVCaptureVideoPreviewLayer(session: captureSession!)
        previewLayer?.frame = view.layer.bounds
        previewLayer?.videoGravity = .resizeAspectFill
        view.layer.addSublayer(previewLayer!)

        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            self?.captureSession?.startRunning()
        }
    }

    private func setupUI() {
        // Cancel button
        let cancelButton = UIButton(type: .system)
        cancelButton.setTitle("Cancel", for: .normal)
        cancelButton.setTitleColor(.white, for: .normal)
        cancelButton.titleLabel?.font = .systemFont(ofSize: 18, weight: .medium)
        cancelButton.addTarget(self, action: #selector(cancelTapped), for: .touchUpInside)
        cancelButton.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(cancelButton)

        // Instruction label
        let instructionLabel = UILabel()
        instructionLabel.text = "Position QR code within frame"
        instructionLabel.textColor = .white
        instructionLabel.font = .systemFont(ofSize: 16, weight: .medium)
        instructionLabel.textAlignment = .center
        instructionLabel.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(instructionLabel)

        NSLayoutConstraint.activate([
            cancelButton.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 20),
            cancelButton.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 20),

            instructionLabel.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -40),
            instructionLabel.centerXAnchor.constraint(equalTo: view.centerXAnchor)
        ])
    }

    private func setupScanningFrame() {
        let frameSize: CGFloat = 280
        let frameRect = CGRect(
            x: (view.bounds.width - frameSize) / 2,
            y: (view.bounds.height - frameSize) / 2,
            width: frameSize,
            height: frameSize
        )

        // Create clean white scanning frame border
        let frameLayer = CAShapeLayer()
        frameLayer.frame = view.bounds
        frameLayer.strokeColor = UIColor.white.cgColor
        frameLayer.lineWidth = 4
        frameLayer.fillColor = UIColor.clear.cgColor
        frameLayer.lineCap = .round
        frameLayer.lineJoin = .round

        let path = UIBezierPath(roundedRect: frameRect, cornerRadius: 16)
        frameLayer.path = path.cgPath

        view.layer.addSublayer(frameLayer)
        scanningFrameLayer = frameLayer
    }

    func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput metadataObjects: [AVMetadataObject], from connection: AVCaptureConnection) {
        captureSession?.stopRunning()

        if let metadataObject = metadataObjects.first {
            guard let readableObject = metadataObject as? AVMetadataMachineReadableCodeObject else { return }
            guard let stringValue = readableObject.stringValue else { return }

            AudioServicesPlaySystemSound(SystemSoundID(kSystemSoundID_Vibrate))

            // Show green success indicator
            showSuccessIndicator()

            // Delay dismissal to show the success animation
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in
                self?.onScan?(stringValue)
                self?.dismiss(animated: true)
            }
        }
    }

    private func showSuccessIndicator() {
        // Change scanning frame to green (no checkmark overlay)
        UIView.animate(withDuration: 0.2) {
            self.scanningFrameLayer?.strokeColor = UIColor.systemGreen.cgColor
            self.scanningFrameLayer?.lineWidth = 6
        }
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)

        if captureSession?.isRunning == true {
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                self?.captureSession?.stopRunning()
            }
        }
    }

    @objc private func cancelTapped() {
        onCancel?()
        dismiss(animated: true)
    }

    private func showError(_ message: String) {
        let alert = UIAlertController(title: "Error", message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default) { [weak self] _ in
            self?.onCancel?()
            self?.dismiss(animated: true)
        })
        present(alert, animated: true)
    }
}
